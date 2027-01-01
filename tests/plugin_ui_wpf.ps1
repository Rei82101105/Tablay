#requires -Version 5.1
# Invoked by plugin_ui.test.cjs against a disposable copy. No Show/ShowDialog.
param([Parameter(Mandatory=$true)][string]$Project)
$ErrorActionPreference = 'Stop'
$projectPath = (Resolve-Path -LiteralPath $Project).ProviderPath
$tempPath = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).ProviderPath.TrimEnd('\')
if ([IO.Path]::GetDirectoryName($projectPath) -ne $tempPath -or
    [IO.Path]::GetFileName($projectPath) -notmatch '^tablay-ui-[a-zA-Z0-9]{6}$' -or
    -not (Test-Path -LiteralPath (Join-Path $projectPath '.ui-test') -PathType Leaf)) {
    throw 'Expected a temporary UI fixture.'
}
. (Join-Path $projectPath 'tools\plugin-ui.ps1')

function Assert-TablayUI([bool]$Value, [string]$Reason) {
    if (-not $Value) { throw $Reason }
}

function Invoke-TablayClick($Button) {
    $Button.RaiseEvent([Windows.RoutedEventArgs]::new([Windows.Controls.Primitives.ButtonBase]::ClickEvent))
}

function Save-TablayPreview([string]$Name,[int]$Width,[int]$Height) {
    $surface = $script:UI.Surface
    Assert-TablayUI (-not $script:UI.Window.IsVisible) 'A test must never show a window.'
    $surface.Measure([Windows.Size]::new($Width,$Height))
    $surface.Arrange([Windows.Rect]::new(0,0,$Width,$Height))
    $surface.UpdateLayout()
    $bitmap = [Windows.Media.Imaging.RenderTargetBitmap]::new(
        $Width,$Height,96,96,[Windows.Media.PixelFormats]::Pbgra32)
    $bitmap.Render($surface)
    $encoder = [Windows.Media.Imaging.PngBitmapEncoder]::new()
    $encoder.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bitmap))
    $file = [IO.File]::Open((Join-Path $projectPath $Name),[IO.FileMode]::CreateNew)
    try { $encoder.Save($file) } finally { $file.Dispose() }
}

# Double-click with only a standard Edge install. Never assume a browser was
# actually loaded from this directory, or apply a change merely by opening it.
$recipePath = $env:TABLAY_JSON
$env:TABLAY_JSON = $null
$script:UI = $null
try {
    Initialize-TablayWindow
    $ui = $script:UI
    Assert-TablayUI ($ui.Root -eq $projectPath) 'UI must only use its own project.'
    Assert-TablayUI ($ui.Last.browser -eq 'edge' -and $ui.Last.inPlace -and $ui.Location.SelectedIndex -eq 1) 'Expected verified original on startup.'
    Assert-TablayUI (-not $ui.Last.added.Count -and -not $ui.Last.removed.Count) 'Startup must show the current selection.'
    Set-TablayPreview -Plugins @($ui.Catalog.id | Where-Object { $_ -notin 'bookmarks','tiles' })
    Save-TablayPreview 'edge.png' 940 728
    $ui.Location.SelectedIndex = 0
    Set-TablayPreview -Plugins @('omni','full','clock')
    Complete-TablayUpdate $ui.Last
} finally {
    if ($script:UI) { Stop-TablayClient }
    $env:TABLAY_JSON = $recipePath
}

# Dragging a recipe onto the launcher reopens it as an uncommitted selection.
$script:UI = $null
try {
    Initialize-TablayWindow
    $ui = $script:UI
    Assert-TablayUI ($ui.Last.browser -eq 'edge' -and -not $ui.Last.inPlace) 'Expected independent Edge.'
    Assert-TablayUI ($ui.Last.current.Count -eq 3) 'Installed plugin list is incorrect.'
    Assert-TablayUI ($ui.Last.plugins.Count -eq 4) $ui.Hint.Text
    Assert-TablayUI ($ui.Labels.clock.Text -eq '待卸载') 'Expected an uninstall indicator.'
    Assert-TablayUI ($ui.Labels.bookmarks.Text -eq '待安装') 'Expected an install indicator.'
    Save-TablayPreview 'selection.png' 940 742
    Save-TablayPreview 'compact.png' 750 530
    Assert-TablayUI ($ui.Scroll.ScrollableHeight -gt 0) 'Small windows must allow scrolling.'

    Invoke-TablayClick $ui.Reset
    Assert-TablayUI ($ui.Last.plugins.Count -eq 3 -and -not $ui.Recipe) 'Reset must discard the imported selection.'
    $ui.Boxes.bookmarks.IsChecked = $true
    Invoke-TablayClick $ui.Boxes.bookmarks
    Assert-TablayUI ($ui.Last.added -contains 'bookmarks') $ui.Hint.Text
    Invoke-TablayClick $ui.All
    Assert-TablayUI ($ui.Last.plugins.Count -eq $ui.Catalog.Count) $ui.Hint.Text
    Invoke-TablayClick $ui.Core
    Assert-TablayUI ($ui.Last.plugins.Count -eq 0) $ui.Hint.Text
    Assert-TablayUI (Test-Path -LiteralPath (Join-Path $projectPath 'dist\installed\edge\plugins')) 'A preview changed files.'
    Assert-TablayUI ((Get-TablayConfirmation $ui.Last) -match '纯内核') 'The confirmation must mention the final selection.'
    Complete-TablayUpdate $ui.Last
    Assert-TablayUI ($ui.Hint.Text -match 'edge://extensions/.*重新加载') $ui.Hint.Text
    Assert-TablayUI (-not (Test-Path -LiteralPath (Join-Path $projectPath 'dist\installed\edge\plugins'))) 'Core still includes plugins.'

    $ui.Location.SelectedIndex = 1
    Assert-TablayUI ($ui.Last.inPlace -and $ui.Last.browser -eq 'edge') 'User-selected original must win.'
    Assert-TablayUI ($ui.Last.current.Count -eq $ui.Catalog.Count) 'An earlier preview changed the original.'
    $ui.Location.SelectedIndex = 0
    $ui.Browser.SelectedIndex = 1
    Assert-TablayUI ($ui.Location.SelectedIndex -eq 1) 'Only a verified Chrome distribution exists. It must be suggested.'
    Assert-TablayUI ($ui.Apply.IsEnabled -and $ui.Last.inPlace -and $ui.Last.browser -eq 'chrome') $ui.Hint.Text
    Set-TablayPreview -File $env:TABLAY_JSON
    Assert-TablayUI ($ui.Last.removed.Count -eq ($ui.Catalog.Count - 4)) 'Incorrect Chrome preview.'
    Save-TablayPreview 'standard.png' 940 742
    Complete-TablayUpdate $ui.Last
    Assert-TablayUI ($ui.Hint.Text -match 'chrome://extensions/.*重新加载') $ui.Hint.Text
    $ui.Location.SelectedIndex = 0
    $ui.Browser.SelectedIndex = 2
    Assert-TablayUI (-not $ui.Last.installed -and $ui.Last.browser -eq 'firefox') 'Expected a new Firefox install.'
    $ui.Location.SelectedIndex = 1
    Assert-TablayUI (-not $ui.Apply.IsEnabled -and $ui.Hint.Text -match 'build.cjs --full') 'An unknown original directory must be blocked.'
    $ui.Location.SelectedIndex = 0
    Set-TablayPreview -File $env:TABLAY_JSON
    $ui.Browser.SelectedIndex = 0
    Assert-TablayUI (-not $ui.Last.inPlace) 'The independent location is the default when both installs exist.'
    Assert-TablayUI ($ui.Last.plugins.Count -eq 4 -and -not $ui.Last.current.Count) 'Recipe was lost on target change.'
    $ui.Browser.SelectedIndex = 2
    Set-TablayPreview -Plugins @('clock')
    Complete-TablayUpdate $ui.Last
    Assert-TablayUI ($ui.Hint.Text -match 'about:debugging.*manifest.json') $ui.Hint.Text
    Assert-TablayUI (-not $ui.Window.IsVisible) 'Unexpected visible test UI.'
    Write-Output 'Invisible WPF selection, controls, paths, previews and commits passed.'
} finally {
    if ($script:UI) { Stop-TablayClient }
}
