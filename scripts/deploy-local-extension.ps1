<#
.SYNOPSIS
  Builds Read Frog Chrome extension locally (unless -SkipBuild) and atomically deploys it
  into an isolated local unpacked directory (default: %LOCALAPPDATA%\read-frog-custom\chrome-mv3).

.EXAMPLE
  # Build current checkout and deploy with Windows toast notification:
  powershell -ExecutionPolicy Bypass -File scripts\deploy-local-extension.ps1

.EXAMPLE
  # Deploy an existing .output\chrome-mv3 build without rebuilding or notifying:
  powershell -ExecutionPolicy Bypass -File scripts\deploy-local-extension.ps1 -SkipBuild -NoNotify
#>
[CmdletBinding()]
param(
  [string]$RepoDir = "",
  [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "read-frog-custom\chrome-mv3"),
  [switch]$SkipBuild,
  [switch]$NoNotify
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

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

if ([string]::IsNullOrWhiteSpace($RepoDir)) {
  $scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Path $MyInvocation.MyCommand.Path -Parent }
  $RepoDir = (Resolve-Path -LiteralPath (Join-Path $scriptDir "..")).Path
} else {
  $RepoDir = (Resolve-Path -LiteralPath $RepoDir).Path
}

if (-not $SkipBuild) {
  Write-Host "Building Chrome extension in $RepoDir ..."
  $prevSkipValidation = $env:WXT_SKIP_ENV_VALIDATION
  Push-Location -LiteralPath $RepoDir
  try {
    $env:WXT_SKIP_ENV_VALIDATION = "true"
    & pnpm build
    if ($LASTEXITCODE -ne 0) {
      throw "pnpm build failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
    if ($null -eq $prevSkipValidation) {
      Remove-Item Env:WXT_SKIP_ENV_VALIDATION -ErrorAction SilentlyContinue
    } else {
      $env:WXT_SKIP_ENV_VALIDATION = $prevSkipValidation
    }
  }
}

$sourceDir = Join-Path $RepoDir ".output\chrome-mv3"
if (-not (Test-Path -LiteralPath (Join-Path $sourceDir "manifest.json"))) {
  throw "Build output missing manifest.json at $sourceDir; aborting without modifying $InstallDir."
}

$pkg = Get-Content -LiteralPath (Join-Path $RepoDir "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$version = [string]$pkg.version
$commit = (& git -C $RepoDir rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or -not $commit) {
  throw "Failed to read git commit SHA from $RepoDir"
}
$shortSha = (& git -C $RepoDir rev-parse --short=8 HEAD).Trim()
$commitSubject = (& git -C $RepoDir log -1 --pretty=%s).Trim()
$builtAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")

$meta = [ordered]@{
  version       = $version
  commit        = $commit
  shortSha      = $shortSha
  builtAt       = $builtAt
  commitSubject = $commitSubject
  source        = "local-build"
}

$parentDir = Split-Path -Path $InstallDir -Parent
$localMetaPath = Join-Path $parentDir "build-meta.json"
$stagingDir = "$InstallDir.staging-" + [Guid]::NewGuid().ToString("N")
$backupDir = "$InstallDir.bak"

New-Item -ItemType Directory -Path $parentDir -Force | Out-Null

try {
  Copy-Item -LiteralPath $sourceDir -Destination $stagingDir -Recurse -Force

  if (-not (Test-Path -LiteralPath (Join-Path $stagingDir "manifest.json"))) {
    throw "Staged directory does not contain manifest.json; aborting without modifying $InstallDir."
  }

  if (Test-Path -LiteralPath $backupDir) {
    Remove-Item -LiteralPath $backupDir -Recurse -Force
  }

  $hadExisting = Test-Path -LiteralPath $InstallDir
  if ($hadExisting) {
    Move-Item -LiteralPath $InstallDir -Destination $backupDir
  }

  try {
    Move-Item -LiteralPath $stagingDir -Destination $InstallDir
    $meta | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $localMetaPath -Encoding UTF8
  } catch {
    if (Test-Path -LiteralPath $InstallDir) {
      Remove-Item -LiteralPath $InstallDir -Recurse -Force -ErrorAction SilentlyContinue
    }
    if ($hadExisting -and (Test-Path -LiteralPath $backupDir)) {
      Move-Item -LiteralPath $backupDir -Destination $InstallDir -ErrorAction SilentlyContinue
    }
    throw
  }

  if (Test-Path -LiteralPath $backupDir) {
    Remove-Item -LiteralPath $backupDir -Recurse -Force
  }

  Write-Host "Deployed Read Frog Custom v$version @ $shortSha"
  Write-Host "Unpacked directory: $InstallDir"
  Write-Host "If Chrome is already open, click Refresh on the extension in chrome://extensions."

  if (-not $NoNotify) {
    Send-UpdateToast -Version $version -ShortSha $shortSha
  }
} finally {
  if (Test-Path -LiteralPath $stagingDir) {
    Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
