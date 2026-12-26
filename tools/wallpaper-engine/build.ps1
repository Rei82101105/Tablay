param([string]$Output = (Join-Path $PSScriptRoot '..\..\dist\wallpaper-engine\TablayWallpaper.exe'))
$ErrorActionPreference = 'Stop'
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
if (!(Test-Path -LiteralPath $compiler)) { throw 'Requires 64-bit Windows 10/11 with .NET Framework 4.8.' }
$Output = [IO.Path]::GetFullPath($Output)
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($Output)) | Out-Null
$refs = @('System.Runtime','System.Runtime.WindowsRuntime','System.Runtime.InteropServices.WindowsRuntime','System.Web.Extensions','System.Drawing','System.Windows.Forms') | ForEach-Object { '/reference:' + (Join-Path $framework ($_ + '.dll')) }
$refs += @('Foundation','Graphics','Storage','System','UI') | ForEach-Object { '/reference:' + (Join-Path $env:WINDIR ('System32\WinMetadata\Windows.' + $_ + '.winmd')) }
$sources = @('Capture.cs','Library.cs','VideoSource.cs','Player.cs','Host.cs') | ForEach-Object { Join-Path $PSScriptRoot $_ }
& $compiler /nologo /utf8output /optimize+ /target:exe /platform:x64 /codepage:65001 "/out:$Output" @refs @sources
if ($LASTEXITCODE -ne 0) { throw 'Unable to build the Tablay Wallpaper Engine helper.' }
Write-Output $Output
