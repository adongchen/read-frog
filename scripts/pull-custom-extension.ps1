<#
.SYNOPSIS
  Pulls the latest pre-built Read Frog custom Chrome extension from GitHub Releases
  into an isolated local unpacked directory (default: %LOCALAPPDATA%\read-frog-custom\chrome-mv3).

.EXAMPLE
  # Pull latest build if newer than installed:
  powershell -ExecutionPolicy Bypass -File scripts\pull-custom-extension.ps1

.EXAMPLE
  # Force re-download and extract:
  powershell -ExecutionPolicy Bypass -File scripts\pull-custom-extension.ps1 -Force

.EXAMPLE
  # Register a Windows logon scheduled task (runs silently at login):
  powershell -ExecutionPolicy Bypass -File scripts\pull-custom-extension.ps1 -RegisterStartupTask
#>
[CmdletBinding()]
param(
  [string]$Repo = "adongchen/read-frog",
  [string]$ReleaseTag = "custom-latest",
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "read-frog-custom\chrome-mv3"),
  [switch]$Force,
  [switch]$RegisterStartupTask,
  [switch]$UnregisterStartupTask
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$TaskName = "ReadFrogCustomExtensionPull"

if ($UnregisterStartupTask) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Removed scheduled task '$TaskName'."
  } else {
    Write-Host "Scheduled task '$TaskName' does not exist."
  }
  exit 0
}

if ($RegisterStartupTask) {
  $scriptPath = (Resolve-Path $PSCommandPath).Path
  $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
  $argList = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$scriptPath`" -Repo `"$Repo`" -ReleaseTag `"$ReleaseTag`" -InstallDir `"$InstallDir`""
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $argList
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
  $trigger.Delay = "PT30S"
  $principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Write-Host "Registered logon task '$TaskName' -> $InstallDir"
  exit 0
}

$baseDownloadUrl = "https://github.com/$Repo/releases/download/$ReleaseTag"
$metaUrl = "$baseDownloadUrl/build-meta.json"
$parentDir = Split-Path -Path $InstallDir -Parent
$localMetaPath = Join-Path $parentDir "build-meta.json"

# Ensure TLS 1.2 on Windows PowerShell 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Write-Host "Checking $metaUrl ..."
$remoteMeta = Invoke-RestMethod -Uri $metaUrl -UseBasicParsing -TimeoutSec 30

if (-not $remoteMeta.commit -or -not $remoteMeta.assetName) {
  throw "Invalid build-meta.json received from $metaUrl"
}

$localCommit = $null
if ((Test-Path $localMetaPath) -and (Test-Path (Join-Path $InstallDir "manifest.json"))) {
  try {
    $localMeta = Get-Content -Path $localMetaPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $localCommit = $localMeta.commit
  } catch {
    $localCommit = $null
  }
}

if (-not $Force -and $localCommit -eq $remoteMeta.commit) {
  Write-Host "Already up to date: v$($remoteMeta.version) @ $($remoteMeta.shortSha) ($InstallDir)"
  exit 0
}

$zipUrl = "$baseDownloadUrl/$($remoteMeta.assetName)"
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("read-frog-pull-" + [Guid]::NewGuid().ToString("N"))
$zipPath = Join-Path $tempRoot $remoteMeta.assetName
$extractDir = Join-Path $tempRoot "extracted"
$backupDir = "$InstallDir.bak"

try {
  New-Item -ItemType Directory -Path $extractDir -Force | Out-Null

  Write-Host "Downloading v$($remoteMeta.version) @ $($remoteMeta.shortSha) ..."
  Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing -TimeoutSec 120

  Expand-Archive -Path $zipPath -DestinationPath $extractDir -Force

  if (-not (Test-Path (Join-Path $extractDir "manifest.json"))) {
    throw "Downloaded archive does not contain manifest.json at its root; aborting without modifying $InstallDir."
  }

  New-Item -ItemType Directory -Path $parentDir -Force | Out-Null

  if (Test-Path $backupDir) {
    Remove-Item -Path $backupDir -Recurse -Force
  }

  $hadExisting = Test-Path $InstallDir
  if ($hadExisting) {
    Move-Item -Path $InstallDir -Destination $backupDir
  }

  try {
    if ((Split-Path -Path $extractDir -Qualifier) -eq (Split-Path -Path $InstallDir -Qualifier)) {
      Move-Item -Path $extractDir -Destination $InstallDir
    } else {
      Copy-Item -Path $extractDir -Destination $InstallDir -Recurse -Force
    }
    $remoteMeta | ConvertTo-Json -Depth 5 | Set-Content -Path $localMetaPath -Encoding UTF8
  } catch {
    if (Test-Path $InstallDir) {
      Remove-Item -Path $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    if ($hadExisting -and (Test-Path $backupDir)) {
      Move-Item -Path $backupDir -Destination $InstallDir -ErrorAction SilentlyContinue
    }
    throw
  }

  if (Test-Path $backupDir) {
    Remove-Item -Path $backupDir -Recurse -Force
  }

  Write-Host "Updated Read Frog Custom to v$($remoteMeta.version) @ $($remoteMeta.shortSha)"
  Write-Host "Unpacked directory: $InstallDir"
  Write-Host "If Chrome is already open, click Refresh on the extension in chrome://extensions."
} finally {
  if (Test-Path $tempRoot) {
    Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
