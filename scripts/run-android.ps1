# Prepends Android SDK platform-tools so `adb` works when not on PATH (common on Windows).
$ErrorActionPreference = 'Stop'

function Get-AndroidSdkRoot {
  if ($env:ANDROID_HOME -and (Test-Path (Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'))) {
    return $env:ANDROID_HOME.TrimEnd('\')
  }
  $default = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
  if (Test-Path (Join-Path $default 'platform-tools\adb.exe')) {
    return $default
  }
  throw @'
Could not find adb.exe under ANDROID_HOME or %LOCALAPPDATA%\Android\Sdk.
Install Android SDK Platform-Tools, or set ANDROID_HOME to your SDK root.
'@
}

$sdkRoot = Get-AndroidSdkRoot
$platformTools = Join-Path $sdkRoot 'platform-tools'
$emulator = Join-Path $sdkRoot 'emulator'

$env:ANDROID_HOME = $sdkRoot
$env:ANDROID_SDK_ROOT = $sdkRoot
$env:Path = "$platformTools;$emulator;" + $env:Path

Write-Host "[run-android] ANDROID_HOME=$sdkRoot" -ForegroundColor Cyan
& adb version
& adb devices -l

$projectRoot = Split-Path $PSScriptRoot
Set-Location $projectRoot
& npx react-native run-android @args
