# Offline check of the actual Full installer with an in-memory registry surrogate.
param([Parameter(Mandatory=$true)][string]$Folder,[Parameter(Mandatory=$true)][string]$Browser)
$ErrorActionPreference='Stop'
$program=Get-ChildItem -LiteralPath $Folder -File -Filter '*.exe' | Select-Object -First 1
[Reflection.Assembly]::Load([IO.File]::ReadAllBytes($program.FullName)) | Out-Null
$base=Join-Path $Folder 'test-only'
$extension=$Folder
$script:registration=''
$script:fail=$false
$script:ignore=$false
$read=[Func[string]]{return $script:registration}
$write=[Action[string]]{param($value) if($script:fail){throw 'Simulated failure'} if(!$script:ignore){$script:registration=$value}}
$installer=[Tablay.Setup.Installer]::new($base,$read,$write)
$installer.Install($extension)
$expected=Join-Path $base "$Browser.json"
if ($script:registration -ne $expected) {throw 'Wrong registration'}
$config=Get-Content -Raw -Encoding UTF8 -LiteralPath $expected | ConvertFrom-Json
if ($config.name -ne 'io.tablay.wallpaper' -or $config.type -ne 'stdio' -or
    $config.path -ne (Join-Path $base 'TablayWallpaper.exe')) {throw 'Wrong host'}
if ($Browser -eq 'firefox') {
    if ($config.allowed_extensions.Count -ne 1 -or $config.allowed_extensions[0] -cne 'tablay@rei82101105.github.io') {throw 'Wrong Firefox extension'}
} else {
    $hash=[Security.Cryptography.SHA256]::Create()
    try { $digest=$hash.ComputeHash([Text.Encoding]::Unicode.GetBytes($extension)) } finally { $hash.Dispose() }
    $id=-join ($digest[0..15] | ForEach-Object { [char](97+($_ -shr 4)); [char](97+($_ -band 15)) })
    if ($config.allowed_origins.Count -ne 1 -or $config.allowed_origins[0] -cne "chrome-extension://$id/") {throw 'Wrong extension ID'}
    $storeId='bmjdldniokfkmelghajpkefgaadijofh'
    $installer.InstallStore($storeId)
    $stored=Get-Content -Raw -Encoding UTF8 -LiteralPath $expected | ConvertFrom-Json
    if ($stored.allowed_origins.Count -ne 1 -or $stored.allowed_origins[0] -cne "chrome-extension://$storeId/") {throw 'Incorrect CRX identity'}
    foreach ($bad in @('*','chrome-extension://*/',$storeId.ToUpperInvariant(),($storeId+'a'),(("a"*31)+'q'))) {
        $rejected=$false
        try { $installer.InstallStore($bad) } catch { $rejected=$true }
        if(!$rejected){throw 'Invalid extension ID accepted'}
    }
    $installer.Install($extension)
    $restored=Get-Content -Raw -Encoding UTF8 -LiteralPath $expected | ConvertFrom-Json
    if ($restored.allowed_origins.Count -ne 1 -or $restored.allowed_origins[0] -cne "chrome-extension://$id/") {throw 'Could not return to unpacked mode'}
}
if ([IO.File]::ReadAllBytes($config.path).Length -lt 8192) {throw 'Empty helper'}
$installer.Install($extension)
$script:registration='other.json'
try { $installer.Install($extension); throw 'overwrote' } catch { if ($_.Exception.Message -eq 'overwrote') {throw} }
if($script:registration -ne 'other.json'){throw 'Replaced other registration'}
$script:registration=$expected
$other=Join-Path $base 'other.json'
[IO.File]::WriteAllText($other,'{}')
$installer.Remove()
if($script:registration -or (Test-Path -LiteralPath $expected) -or !(Test-Path -LiteralPath $other) -or !(Test-Path -LiteralPath $config.path)) {throw 'Shared uninstall failed'}
[IO.File]::Delete($other)
$installer.Install($extension)
$installer.Remove()
if(Test-Path -LiteralPath $config.path){throw 'Uninstall failed'}
$script:fail=$true
try { $installer.Install($extension); throw 'registered' } catch { if ($_.Exception.Message -eq 'registered') {throw} }
if((Test-Path -LiteralPath $config.path) -or (Test-Path -LiteralPath $expected)){throw 'Rollback failed'}
$script:fail=$false
$script:ignore=$true
try { $installer.Install($extension); throw 'unverified' } catch { if ($_.Exception.Message -eq 'unverified') {throw} }
if((Test-Path -LiteralPath $config.path) -or (Test-Path -LiteralPath $expected)){throw 'Unverified install was not rolled back'}
$script:ignore=$false
[IO.File]::WriteAllText((Join-Path $extension 'manifest.json'),'{}')
try { $installer.Install($extension); throw 'invalid' } catch { if ($_.Exception.Message -eq 'invalid') {throw} }
if($script:registration){throw 'Mismatched folder accepted'}
Write-Output "$Browser full helper OK"
