#requires -Version 5.1
# The launcher honors the system's script policy. All writes and validation go
# through the same local createManager session as the console installer.
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

function Start-TablayClient {
    $node = Get-Command -Name node.exe -CommandType Application | Select-Object -First 1
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $node.Source
    $start.Arguments = 'tools/plugin-ui.cjs'
    $start.WorkingDirectory = $script:UI.Root
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $utf8 = [Text.UTF8Encoding]::new($false)
    $start.StandardOutputEncoding = $utf8
    $start.StandardErrorEncoding = $utf8
    $client = [Diagnostics.Process]::Start($start)
    $script:UI.Client = $client
    $script:UI.Errors = $client.StandardError.ReadToEndAsync()
    $script:UI.Writer = [IO.StreamWriter]::new($client.StandardInput.BaseStream, $utf8)
    $script:UI.Writer.AutoFlush = $true
}

function Stop-TablayClient {
    if ($script:UI.Writer) { $script:UI.Writer.Dispose() }
    if ($script:UI.Client) {
        # Closing stdin is sufficient. Never terminate an in-flight file switch.
        [void]$script:UI.Client.WaitForExit(2000)
        $script:UI.Client.Dispose()
        $script:UI.Client = $null
    }
}

function Send-TablayRequest([hashtable]$Data) {
    $ui = $script:UI
    if ($ui.Busy) { throw '上次操作尚未完成，请稍后再试。' }
    $ui.Busy = $true
    try {
        $ui.Writer.WriteLine((ConvertTo-Json -InputObject $Data -Depth 6 -Compress))
        $task = $ui.Client.StandardOutput.ReadLineAsync()
        if (-not $task.Wait(45)) {
            # Keep WPF painting during a build. No second request can interleave.
            $ui.Surface.IsHitTestVisible = $false
            $ui.Progress.Visibility = 'Visible'
            $frame = [Windows.Threading.DispatcherFrame]::new()
            $timer = [Windows.Threading.DispatcherTimer]::new()
            $timer.Interval = [TimeSpan]::FromMilliseconds(35)
            $timer.Add_Tick({ if ($task.IsCompleted) { $frame.Continue = $false } })
            $timer.Start()
            try { [Windows.Threading.Dispatcher]::PushFrame($frame) }
            finally { $timer.Stop() }
        }
        $line = $task.GetAwaiter().GetResult()
        if (-not $line) { throw '本地管理器已退出。请重新打开，或使用 Tablay-Plugins.cmd。' }
        $reply = ConvertFrom-Json -InputObject $line
        if (-not $reply.ok) { throw $reply.error }
        return $reply
    } finally {
        $ui.Progress.Visibility = 'Collapsed'
        $ui.Surface.IsHitTestVisible = $true
        $ui.Busy = $false
    }
}

function New-TablayCard($Plugin) {
    $ui = $script:UI
    $id = $Plugin.id
    $icon = switch ($id) {
        'omni'      { 'E721', '#E0EFFF', '#2165C1' }
        'music'     { 'E8D6', '#F0E8FF', '#7346CA' }
        'full'      { 'E8EA', '#E7E9FF', '#5056CC' }
        'directory' { 'E774', '#DFF4F0', '#107B71' }
        'bookmarks' { 'E734', '#FFF0D7', '#B6680B' }
        'wallpaper' { 'E8B9', '#DAF2F9', '#097591' }
        'wallengine' { 'E7F4', '#E7ECFF', '#405FA0' }
        'clock'     { 'E823', '#E8EEFA', '#455F97' }
        'tiles'     { 'E80A', '#E5EBFF', '#3D5FB7' }
        default     { 'E74C', '#E3EEFC', '#376AB6' }
    }
    $box = [Windows.Controls.CheckBox]::new()
    $box.Tag = $id
    $box.ToolTip = $Plugin.about
    [Windows.Automation.AutomationProperties]::SetName($box, $Plugin.name)
    $row = [Windows.Controls.DockPanel]::new()
    $box.Content = $row
    $badge = [Windows.Controls.Border]::new()
    $badge.Width = 37
    $badge.Height = 37
    $badge.CornerRadius = '9'
    $badge.Background = $icon[1]
    $badge.Margin = '0,0,13,0'
    $glyph = [Windows.Controls.TextBlock]::new()
    $glyph.FontFamily = 'Segoe MDL2 Assets'
    $glyph.FontSize = 20
    $glyph.Text = [char][Convert]::ToInt32($icon[0],16)
    $glyph.VerticalAlignment = 'Center'
    $glyph.HorizontalAlignment = 'Center'
    $glyph.Foreground = $icon[2]
    $badge.Child = $glyph
    [void]$row.Children.Add($badge)
    $body = [Windows.Controls.StackPanel]::new()
    $body.VerticalAlignment = 'Center'
    [void]$row.Children.Add($body)
    $heading = [Windows.Controls.DockPanel]::new()
    [void]$body.Children.Add($heading)
    $status = [Windows.Controls.TextBlock]::new()
    $status.FontSize = 12
    $status.VerticalAlignment = 'Center'
    $status.Margin = '8,0,0,0'
    [Windows.Controls.DockPanel]::SetDock($status, 'Right')
    [void]$heading.Children.Add($status)
    $label = [Windows.Controls.TextBlock]::new()
    $label.Text = $Plugin.name
    $label.TextTrimming = 'CharacterEllipsis'
    $label.FontWeight = 'SemiBold'
    $label.FontSize = 15
    $label.Foreground = '#182C43'
    [void]$heading.Children.Add($label)
    $about = [Windows.Controls.TextBlock]::new()
    # Short labels stay readable at the default width. The full descriptions
    # from the catalog remain available on hover.
    $about.Text = switch ($id) {
        'omni' { '输入一次，同时在多个网站搜索。' }
        'directory' { '用四种布局管理网站和文件夹。' }
        'wallpaper' { '浏览在线图库，或每天自动更换必应壁纸。' }
        'wallengine' { '浏览本地 Wallpaper Engine 项目，播放视频、场景与网页壁纸。' }
        default { $Plugin.about }
    }
    $about.Foreground = '#536883'
    $about.TextWrapping = 'Wrap'
    $about.TextTrimming = 'CharacterEllipsis'
    $about.FontSize = 13
    $about.Margin = '0,4,0,0'
    $about.MaxHeight = 36
    [void]$body.Children.Add($about)
    $box.Add_Click({ Invoke-TablayEdit { Set-TablayPreview -Plugins @(Get-TablayChoice) } })
    $ui.Boxes[$id] = $box
    $ui.Labels[$id] = $status
    $ui.Names[$id] = $Plugin.name
    [void]$ui.Cards.Children.Add($box)
}

function Get-TablayChoice {
    foreach ($plugin in $script:UI.Catalog) {
        if ($script:UI.Boxes[$plugin.id].IsChecked) { $plugin.id }
    }
}

function Get-TablayNames($Ids) {
    $list = foreach ($id in $Ids) {
        if ($script:UI.Names.ContainsKey($id)) { $script:UI.Names[$id] } else { $id }
    }
    return ($list -join '、')
}

function Set-TablayHint([string]$Text, [string]$Color = '#536883') {
    $script:UI.Hint.Text = $Text
    $script:UI.Hint.ToolTip = $Text
    $script:UI.Hint.Foreground = $Color
}

function Get-TablayChanges($Plan) {
    $changes = @()
    if ($Plan.added.Count) { $changes += '将安装 ' + (Get-TablayNames $Plan.added) }
    if ($Plan.removed.Count) { $changes += '将卸载 ' + (Get-TablayNames $Plan.removed) }
    if ($changes.Count) { return $changes -join '    ·    ' }
    if (-not $Plan.installed) { return '将生成纯内核，不安装任何插件' }
    if (-not $Plan.plugins.Count) { return '已安装纯内核' }
    return '当前选择与已安装的插件一致'
}

function Show-TablayPlan($Plan) {
    $ui = $script:UI
    $ui.Last = $Plan
    $ui.Directory.Text = $Plan.dir
    $ui.Directory.ToolTip = $Plan.dir
    $ui.Count.Text = '已选 ' + $Plan.plugins.Count + ' / ' + $ui.Catalog.Count
    $ui.Installed.Text = if (-not $Plan.installed) { '尚未生成' }
        elseif (-not $Plan.current.Count) { '已装纯内核' }
        else { '已安装 ' + $Plan.current.Count + ' 项' }
    foreach ($id in $ui.Boxes.Keys) {
        $ui.Boxes[$id].IsChecked = $Plan.plugins -contains $id
        $status = $ui.Labels[$id]
        if ($Plan.added -contains $id) { $status.Text = '待安装'; $status.Foreground = '#1364BC' }
        elseif ($Plan.removed -contains $id) { $status.Text = '待卸载'; $status.Foreground = '#B4452D' }
        elseif ($Plan.current -contains $id) { $status.Text = '已安装'; $status.Foreground = '#19775D' }
        else { $status.Text = '未安装'; $status.Foreground = '#63758F' }
    }
    $ui.Changes.Text = Get-TablayChanges $Plan
    $ui.Changes.ToolTip = $ui.Changes.Text
    $ui.Apply.Content = if (-not $Plan.installed) { '生成扩展' }
        elseif ($Plan.added.Count -or $Plan.removed.Count) { '应用更改' }
        else { '更新扩展' }
    if ($Plan.dependencies.Count) {
        Set-TablayHint ('已自动选中所需插件 ' + (Get-TablayNames $Plan.dependencies) + '。')
    } elseif ($ui.Recipe) {
        Set-TablayHint ('已导入 ' + [IO.Path]::GetFileName($ui.Recipe) + '。请核对目标目录和保留的插件。')
    } elseif ($Plan.inPlace) {
        Set-TablayHint '沿用原目录。应用后，常规构建也会保留这份选择。'
    } elseif (-not $Plan.installed) {
        Set-TablayHint '已有 Tablay 时请核对加载目录。切换目录可能改变扩展 ID，个人数据不会自动迁移。'
    } else {
        Set-TablayHint '应用后请在浏览器的扩展管理页重新加载 Tablay。'
    }
}

function Get-TablayTarget {
    $ui = $script:UI
    $browser = @('edge','chrome','firefox')[$ui.Browser.SelectedIndex]
    return @{browser=$browser; inPlace=($ui.Location.SelectedIndex -eq 1)}
}

function Set-TablayPreview([string[]]$Plugins, [string]$File) {
    $request = Get-TablayTarget
    $request.action = 'preview'
    if ($File) { $request.file = $File } else { $request.plugins = @($Plugins) }
    $plan = Send-TablayRequest $request
    $script:UI.Recipe = $File
    Show-TablayPlan $plan
}

function Set-TablayAvailable([bool]$Available) {
    foreach ($control in 'Cards','Actions','Apply','Import','Copy') {
        $script:UI[$control].IsEnabled = $Available
    }
}

function Select-TablayLocation([int]$Index) {
    $script:UI.Selecting = $true
    try { $script:UI.Location.SelectedIndex = $Index }
    finally { $script:UI.Selecting = $false }
}

function Update-TablayTarget([switch]$Detect) {
    $ui = $script:UI
    if ($ui.Selecting) { return }
    if ($Detect) { Select-TablayLocation 0 }
    $target = Get-TablayTarget
    $target.action = 'status'
    try {
        $plan = Send-TablayRequest $target
    } catch {
        $ui.Last = $null
        $prefix = if ($target.inPlace) { 'dist' } else { 'dist\installed' }
        $ui.Directory.Text = [IO.Path]::Combine($ui.Root,$prefix,$target.browser)
        $ui.Directory.ToolTip = $ui.Directory.Text
        $ui.Installed.Text = '暂不可用'
        $ui.Changes.Text = '此目录暂时无法使用'
        $ui.Changes.ToolTip = $ui.Changes.Text
        $ui.Count.Text = ''
        foreach ($id in $ui.Boxes.Keys) {
            $ui.Boxes[$id].IsChecked = $false
            $ui.Labels[$id].Text = ''
        }
        Set-TablayAvailable $false
        Set-TablayHint $_.Exception.Message '#AC492A'
        return
    }
    if ($Detect -and -not $plan.installed) {
        # Only suggest a registered distribution if the independent target
        # is empty. Never infer a target merely from its directory name.
        $target.inPlace = $true
        try { $existing = Send-TablayRequest $target } catch { $existing = $null }
        if ($existing -and $existing.installed) {
            Select-TablayLocation 1
            $plan = $existing
        }
    }
    Set-TablayAvailable $true
    Show-TablayPlan $plan
    if ($ui.Recipe) { Invoke-TablayEdit { Set-TablayPreview -File $script:UI.Recipe } }
}

function Invoke-TablayEdit([scriptblock]$Action) {
    if ($script:UI.Busy) { return }
    try { & $Action } catch {
        if ($script:UI.Last) { Show-TablayPlan $script:UI.Last }
        Set-TablayHint $_.Exception.Message '#AC492A'
    }
}

function Get-TablayConfirmation($Plan) {
    $names = if ($Plan.plugins.Count) { Get-TablayNames $Plan.plugins } else { '纯内核' }
    $destination = if ($Plan.inPlace) { '沿用原目录，后续构建将保留这份选择。' }
        elseif (-not $Plan.installed) { '更换目录可能改变扩展 ID，原有数据不会自动迁移。' }
        else { '更新后请重新加载浏览器中的 Tablay。' }
    $lines = @(
        ($script:UI.Browser.SelectedItem + '   ·   ' + $script:UI.Location.SelectedItem)
        $Plan.dir
        ''
        (Get-TablayChanges $Plan)
        ('完成后保留 ' + $names)
        ''
        $destination
        '确认应用到以上目录？'
    )
    return $lines -join [Environment]::NewLine
}

function Complete-TablayUpdate($Plan) {
    $ui = $script:UI
    $ui.Changes.Text = '正在检查和生成扩展…'
    $result = Send-TablayRequest @{action='commit'; revision=$Plan.revision}
    $ui.Recipe = ''
    Show-TablayPlan $result
    $ui.Changes.Text = '已完成   ·   ' + $ui.Installed.Text
    $ui.Changes.ToolTip = $result.dir
    $page = switch ($result.browser) {
        'edge' { 'edge://extensions/' }
        'chrome' { 'chrome://extensions/' }
        'firefox' { 'about:debugging#/runtime/this-firefox' }
    }
    $message = if ($Plan.installed) {
        "前往 $page 点击 Tablay 的「重新加载」，再打开新标签页。请勿移除扩展。"
    } elseif ($result.browser -eq 'firefox') {
        "前往 $page 临时载入上方目录中的 manifest.json。下次修改后点击「重新加载」。"
    } else {
        "前往 $page 开启开发者模式，加载上方的未打包目录。下次修改后点击「重新加载」。"
    }
    Set-TablayHint $message '#166C52'
}

function Confirm-TablayUpdate {
    $ui = $script:UI
    # Refresh before asking. The Node child holds precisely this plan, checks
    # the receipt again when committing and rejects a stale revision.
    Set-TablayPreview -Plugins @(Get-TablayChoice)
    $plan = $ui.Last
    $answer = [Windows.MessageBox]::Show($ui.Window, (Get-TablayConfirmation $plan),
        '确认应用到 Tablay', 'OKCancel', 'Question', 'OK')
    if ($answer -eq 'OK') { Complete-TablayUpdate $plan }
}

function Initialize-TablayWindow {
    $xaml = Join-Path $PSScriptRoot 'plugin-ui.xaml'
    $reader = [Xml.XmlReader]::Create($xaml)
    try { $window = [Windows.Markup.XamlReader]::Load($reader) }
    finally { $reader.Close() }
    $script:UI = @{
        Root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
        Window = $window
        Boxes = @{}
        Names = @{}
        Labels = @{}
        Busy = $false
        Selecting = $false
        Last = $null
        Writer = $null
        Client = $null
        Recipe = $env:TABLAY_JSON
    }
    $ui = $script:UI
    foreach ($name in 'Surface','Browser','Location','Installed','Directory','Copy','Import','Actions','Reset',
             'Core','All','Count','Scroll','Cards','Changes','Hint','Progress','Apply','Logo') {
        $ui[$name] = $window.FindName($name)
    }
    $area = [Windows.SystemParameters]::WorkArea
    $window.Height = [Math]::Min($window.Height, $area.Height)
    $window.Width = [Math]::Min($window.Width, $area.Width)
    $icon = Join-Path $ui.Root 'assets\128.png'
    if (Test-Path -LiteralPath $icon -PathType Leaf) {
        $bitmap = [Windows.Media.Imaging.BitmapImage]::new()
        $bitmap.BeginInit()
        $bitmap.CacheOption = 'OnLoad'
        $bitmap.UriSource = [Uri]::new($icon)
        $bitmap.EndInit()
        $bitmap.Freeze()
        $window.Icon = $bitmap
        $ui.Logo.Source = $bitmap
    }
    Start-TablayClient
    $ui.Catalog = (Send-TablayRequest @{action='catalog'}).catalog
    foreach ($item in $ui.Catalog) { New-TablayCard $item }
    foreach ($name in 'Edge','Chrome','Firefox') { [void]$ui.Browser.Items.Add($name) }
    foreach ($name in '独立版   ·   dist/installed','沿用原目录   ·   dist') { [void]$ui.Location.Items.Add($name) }
    $ui.Browser.SelectedIndex = 0
    $ui.Location.SelectedIndex = 0
    $ui.Browser.Add_SelectionChanged({ Update-TablayTarget -Detect })
    $ui.Location.Add_SelectionChanged({ Update-TablayTarget })
    $ui.Reset.Add_Click({ $script:UI.Recipe = ''; Update-TablayTarget })
    $ui.Core.Add_Click({ Invoke-TablayEdit { Set-TablayPreview -Plugins @() } })
    $ui.All.Add_Click({ Invoke-TablayEdit { Set-TablayPreview -Plugins @($script:UI.Catalog.id) } })
    $ui.Copy.Add_Click({
        Invoke-TablayEdit {
            [Windows.Clipboard]::SetText($script:UI.Directory.Text)
            Set-TablayHint '已复制安装目录。' '#166C52'
        }
    })
    $ui.Apply.Add_Click({ Invoke-TablayEdit { Confirm-TablayUpdate } })
    $ui.Import.Add_Click({
        Invoke-TablayEdit {
            $dialog = [Microsoft.Win32.OpenFileDialog]::new()
            $dialog.Title = '导入 Tablay 插件清单'
            $dialog.Filter = 'Tablay 安装清单 (*.json)|*.json'
            if ($dialog.ShowDialog($script:UI.Window)) { Set-TablayPreview -File $dialog.FileName }
        }
    })
    $window.Add_PreviewDragOver({
        param($source, $eventArgs)
        $eventArgs.Handled = $true
        $eventArgs.Effects = 'None'
        if ($script:UI.Import.IsEnabled -and $eventArgs.Data.GetDataPresent([Windows.DataFormats]::FileDrop)) {
            $eventArgs.Effects = 'Copy'
        }
    })
    $window.Add_PreviewDrop({
        param($source, $eventArgs)
        $eventArgs.Handled = $true
        if (-not $script:UI.Import.IsEnabled) { return }
        $files = $eventArgs.Data.GetData([Windows.DataFormats]::FileDrop)
        if ($files -and $files.Length -eq 1) {
            Invoke-TablayEdit { Set-TablayPreview -File $files[0] }
        } else { Set-TablayHint '一次请拖入一个本地 JSON 清单。' '#AC492A' }
    })
    $window.Add_PreviewKeyDown({ param($source, $eventArgs) if ($script:UI.Busy) { $eventArgs.Handled = $true } })
    $window.Add_Closing({ param($source, $eventArgs) if ($script:UI.Busy) { $eventArgs.Cancel = $true } })
    Update-TablayTarget -Detect
}

# Tests dot-source the definitions to render the content without a visible HWND.
if ($MyInvocation.InvocationName -ne '.') {
    $script:UI = $null
    try {
        Initialize-TablayWindow
        [void]$script:UI.Window.ShowDialog()
    } catch {
        Write-Warning $_.Exception.Message
        exit 1
    } finally {
        if ($script:UI) { Stop-TablayClient }
    }
}
