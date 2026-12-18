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
  # Register Windows scheduled task (at logon + daily 07:00 with wake catch-up):
  powershell -ExecutionPolicy Bypass -File scripts\pull-custom-extension.ps1 -RegisterStartupTask
#>
[CmdletBinding()]
param(
  [string]$Repo = "adongchen/read-frog",
  [string]$ReleaseTag = "custom-latest",
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "read-frog-custom\chrome-mv3"),
  [string]$DailyAt = "07:00",
  [int]$MaxRetries = 4,
  [int]$RetryDelaySeconds = 10,
  [switch]$Force,
  [switch]$NoNotify,
  [switch]$RegisterStartupTask,
  [switch]$UnregisterStartupTask
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$TaskName = "ReadFrogCustomExtensionPull"

function Invoke-WithRetry {
  param(
    [Parameter(Mandatory = $true)]
    [scriptblock]$Action,
    [int]$Attempts = 4,
    [int]$DelaySeconds = 10
  )

  $totalAttempts = [Math]::Max(1, $Attempts)
  for ($attempt = 1; $attempt -le $totalAttempts; $attempt++) {
    try {
      return & $Action
    } catch {
      if ($attempt -ge $totalAttempts) {
        throw
      }
      Start-Sleep -Seconds $DelaySeconds
    }
  }
}

function Send-UpdateToast {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Version,
    [Parameter(Mandatory = $true)]
    [string]$ShortSha
  )

  try {
    $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]

    $chromeRunning = @(Get-Process -Name "chrome" -ErrorAction SilentlyContinue).Count -gt 0

    # Windows PowerShell 5.1 reads BOM-less UTF-8 scripts using the system ANSI code page (e.g. GB2312),
    # so keep localized toast strings ASCII-escaped to avoid mojibake.
    $title = ([Regex]::Unescape("Read Frog \u5df2\u66f4\u65b0\u5230 v")) + "$Version ($ShortSha)"
    if ($chromeRunning) {
      $message = [Regex]::Unescape("Chrome \u6b63\u5728\u8fd0\u884c\uff0c\u8bf7\u5728 chrome://extensions \u5237\u65b0\u6269\u5c55\u6216\u91cd\u542f\u6d4f\u89c8\u5668\u751f\u6548\u3002")
    } else {
      $message = [Regex]::Unescape("\u65b0\u7248\u672c\u5df2\u5c31\u7eea\uff0c\u4e0b\u6b21\u6253\u5f00 Chrome \u81ea\u52a8\u751f\u6548\u3002")
    }

    $escapedTitle = [System.Security.SecurityElement]::Escape($title)
    $escapedMessage = [System.Security.SecurityElement]::Escape($message)
    $toastXml = @"
<toast>
  <visual>
    <binding template="ToastGeneric">
      <text>$escapedTitle</text>
      <text>$escapedMessage</text>
    </binding>
  </visual>
</toast>
"@

    $xmlDoc = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xmlDoc.LoadXml($toastXml)

    $appId = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe"
    $toast = [Windows.UI.Notifications.ToastNotification]::new($xmlDoc)
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
    Start-Sleep -Milliseconds 300
  } catch {
    Write-Warning "Failed to show Windows toast notification: $($_.Exception.Message)"
  }
}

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
  $dailyTime = [DateTime]::ParseExact($DailyAt, "HH:mm", [System.Globalization.CultureInfo]::InvariantCulture)

  $powershellPath = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  $conhostPath = Join-Path $env:SystemRoot "System32\conhost.exe"
  $psArgs = @(
    "-NoProfile",
    "-NonInteractive",
    "-WindowStyle Hidden",
    "-ExecutionPolicy Bypass",
    "-File `"$scriptPath`"",
    "-Repo `"$Repo`"",
    "-ReleaseTag `"$ReleaseTag`"",
    "-InstallDir `"$InstallDir`""
  )
  if ($NoNotify) {
    $psArgs += "-NoNotify"
  }

  # Launch via conhost.exe --headless so scheduled runs do not flash a console window before -WindowStyle Hidden applies.
  if (Test-Path $conhostPath) {
    $action = New-ScheduledTaskAction -Execute $conhostPath -Argument ("--headless `"$powershellPath`" " + ($psArgs -join " "))
  } else {
    $action = New-ScheduledTaskAction -Execute $powershellPath -Argument ($psArgs -join " ")
  }

  $logonTrigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
  $logonTrigger.Delay = "PT30S"
  $dailyTrigger = New-ScheduledTaskTrigger -Daily -At $dailyTime

  $principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 5) `
    -MultipleInstances IgnoreNew

  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($logonTrigger, $dailyTrigger) -Principal $principal -Settings $settings -Force | Out-Null
  Write-Host "Registered scheduled task '$TaskName' (AtLogOn +30s, Daily $DailyAt with wake catch-up) -> $InstallDir"
  exit 0
}

$baseDownloadUrl = "https://github.com/$Repo/releases/download/$ReleaseTag"
$metaUrl = "$baseDownloadUrl/build-meta.json"
$parentDir = Split-Path -Path $InstallDir -Parent
$localMetaPath = Join-Path $parentDir "build-meta.json"

# Ensure TLS 1.2 on Windows PowerShell 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Write-Host "Checking $metaUrl ..."
# Retry briefly so wake-from-sleep runs tolerate Wi-Fi / proxy reconnection latency.
$remoteMeta = Invoke-WithRetry -Attempts $MaxRetries -DelaySeconds $RetryDelaySeconds -Action {
  Invoke-RestMethod -Uri $metaUrl -UseBasicParsing -TimeoutSec 30
}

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
  Invoke-WithRetry -Attempts $MaxRetries -DelaySeconds $RetryDelaySeconds -Action {
    Invoke-WebRequest -Uri $zipUrl -OutFile $zipPath -UseBasicParsing -TimeoutSec 120
  }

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

  if (-not $NoNotify) {
    Send-UpdateToast -Version $remoteMeta.version -ShortSha $remoteMeta.shortSha
  }
} finally {
  if (Test-Path $tempRoot) {
    Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
