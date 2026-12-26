param(
    [ValidateSet('install','remove','check')][string]$Action='install',
    [ValidateSet('edge','chrome','firefox','chromium')][string]$Browser='edge',
    [string]$Extension
)
$ErrorActionPreference='Stop'
$Browser=$Browser.ToLowerInvariant()
$name='io.tablay.wallpaper'
$vendors=@{edge='Microsoft\Edge'; chrome='Google\Chrome'; chromium='Chromium'; firefox='Mozilla'}
$keyPath='Software\'+$vendors[$Browser]+'\NativeMessagingHosts\'+$name
$base=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Tablay\WallpaperEngine'
$manifest=Join-Path $base "$Browser.json"
$exe=Join-Path $base 'TablayWallpaper.exe'
$homeKey=[Microsoft.Win32.Registry]::CurrentUser
function Get-TablayHostPath {
    $key=$homeKey.OpenSubKey($keyPath)
    if ($null -eq $key) { return $null }
    try { return $key.GetValue('') } finally { $key.Close() }
}
function Assert-TablayHostPath([string]$path) {
    if (Test-Path -LiteralPath $path) {
        $item=Get-Item -LiteralPath $path -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link: $path" }
    }
}
function Get-TablayExtensionId([string]$folder) {
    # Chromium hashes the absolute unpacked path as UTF-16 on Windows.
    # Preserve junction names: the loaded path, not its target, owns the ID.
    $folder=[IO.Path]::GetFullPath($folder).TrimEnd('\')
    $folder=$folder.Substring(0,1).ToUpperInvariant()+$folder.Substring(1)
    $info=Get-Content -LiteralPath (Join-Path $folder 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($info.name -ne 'Tablay' -or $info.chrome_url_overrides.newtab -ne 'index.html') { throw 'Expected a Tablay extension folder.' }
    $hash=[Security.Cryptography.SHA256]::Create()
    try {
        $bytes=if ($info.key) { [Convert]::FromBase64String($info.key) } else { [Text.Encoding]::Unicode.GetBytes($folder) }
        $digest=$hash.ComputeHash([byte[]]$bytes)
        return -join ($digest[0..15] | ForEach-Object { [char](97+($_ -shr 4)); [char](97+($_ -band 15)) })
    } finally { $hash.Dispose() }
}
foreach ($path in @((Split-Path -Parent $base),$base,$manifest,$exe)) { Assert-TablayHostPath $path }
$current=Get-TablayHostPath
if ($current -and $current -ne $manifest) { throw 'This browser already uses a different host location. No changes made.' }
if ($Action -eq 'check') {
    if ($current -ne $manifest -or !(Test-Path -LiteralPath $exe -PathType Leaf)) { throw "Not connected: $Browser" }
    Get-Content -LiteralPath $manifest -Raw -Encoding UTF8
    & $exe --check
    exit $LASTEXITCODE
}
if ($Action -eq 'remove') {
    if ($current -eq $manifest) { $homeKey.DeleteSubKey($keyPath,$false) }
    if (Test-Path -LiteralPath $manifest -PathType Leaf) { Remove-Item -LiteralPath $manifest }
    if ((Test-Path -LiteralPath $exe -PathType Leaf) -and !(Get-ChildItem -LiteralPath $base -Filter '*.json' -File)) {
        Remove-Item -LiteralPath $exe
    }
    if ((Test-Path -LiteralPath $base) -and !(Get-ChildItem -LiteralPath $base -Force)) { [IO.Directory]::Delete($base,$false) }
    Write-Output "Disconnected Tablay for $Browser"
    exit 0
}
$registration=[ordered]@{name=$name; description='Tablay local Wallpaper Engine projects'; path=$exe; type='stdio'}
if ($Browser -eq 'firefox') {
    $registration.allowed_extensions=@('tablay@rei82101105.github.io')
} else {
    # Updating a working registration must not replace the ID of an Edge
    # installation loaded from its own junction with the unpacked build ID.
    if (!$Extension -and $current -eq $manifest -and (Test-Path -LiteralPath $manifest -PathType Leaf)) {
        $old=Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($old.name -eq $name -and $old.path -eq $exe -and $old.allowed_origins.Count -eq 1 -and
            $old.allowed_origins[0] -cmatch '^chrome-extension://([a-p]{32})/$') { $Extension=$Matches[1] }
    }
    if (!$Extension) {
        $Extension=Join-Path $PSScriptRoot "..\..\dist\installed\$Browser"
        if (!(Test-Path -LiteralPath (Join-Path $Extension 'manifest.json'))) { $Extension=Join-Path $PSScriptRoot "..\..\dist\$Browser" }
    }
    if ($Extension -cnotmatch '^[a-p]{32}$') { $Extension=Get-TablayExtensionId $Extension }
    if ($Extension -cnotmatch '^[a-p]{32}$') { throw 'Invalid extension ID.' }
    $registration.allowed_origins=@("chrome-extension://$Extension/")
}
[IO.Directory]::CreateDirectory($base) | Out-Null
$staged=Join-Path $base ('Tablay-'+[Guid]::NewGuid().ToString('N')+'.exe')
$backup=$staged+'.bak'
try {
    & (Join-Path $PSScriptRoot 'build.ps1') -Output $staged | Out-Null
    & $staged --check
    if ($LASTEXITCODE -ne 0) { throw 'The local helper check failed.' }
    if (Test-Path -LiteralPath $exe) { [IO.File]::Replace($staged,$exe,$backup) }
    else { [IO.File]::Move($staged,$exe) }
} finally {
    if (Test-Path -LiteralPath $backup -PathType Leaf) { Remove-Item -LiteralPath $backup }
    if (Test-Path -LiteralPath $staged -PathType Leaf) { Remove-Item -LiteralPath $staged }
}
[IO.File]::WriteAllText($manifest,($registration | ConvertTo-Json -Depth 3),(New-Object System.Text.UTF8Encoding($false)))
$key=$homeKey.CreateSubKey($keyPath)
try { $key.SetValue('',$manifest,[Microsoft.Win32.RegistryValueKind]::String) } finally { $key.Close() }
Write-Output "Connected Tablay for $Browser. Open Wallpaper Engine in Tablay settings."
