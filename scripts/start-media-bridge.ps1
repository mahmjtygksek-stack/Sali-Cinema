$ErrorActionPreference = "Stop"

$bridgeRoot = "D:\SaliCinema"
$zurgPath = Join-Path $bridgeRoot "tools\zurg-v0.9.3-final\zurg.exe"
$zurgConfig = Join-Path $bridgeRoot "config\zurg.yml"
$rcloneConfig = Join-Path $bridgeRoot "config\rclone.conf"
$cacheRoot = Join-Path $bridgeRoot "cache\rclone-vfs"
$logRoot = Join-Path $bridgeRoot "logs"

if (-not (Test-Path -LiteralPath $zurgPath)) {
  exit 10
}

$runningZurg = Get-CimInstance Win32_Process -Filter "Name='zurg.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.ExecutablePath -eq $zurgPath } |
  Select-Object -First 1

if (-not $runningZurg) {
  Start-Process `
    -FilePath $zurgPath `
    -ArgumentList @("--config", $zurgConfig) `
    -WorkingDirectory $bridgeRoot `
    -WindowStyle Hidden
}

$zurgDeadline = (Get-Date).AddSeconds(60)
do {
  try {
    $zurgHealth = Invoke-WebRequest `
      -UseBasicParsing `
      -Uri "http://127.0.0.1:9999/http/version.txt" `
      -TimeoutSec 2
  } catch {
    $zurgHealth = $null
  }

  if (-not $zurgHealth) {
    Start-Sleep -Milliseconds 500
  }
} while (-not $zurgHealth -and (Get-Date) -lt $zurgDeadline)

if (-not $zurgHealth) {
  exit 11
}

if (Test-Path -LiteralPath "Z:\__all__") {
  exit 0
}

if (Test-Path -LiteralPath "Z:\") {
  exit 12
}

$rclonePackageRoot = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
$rclonePath = Get-ChildItem `
  -LiteralPath $rclonePackageRoot `
  -File `
  -Recurse `
  -Filter "rclone.exe" `
  -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match "Rclone\.Rclone_" } |
  Sort-Object FullName -Descending |
  Select-Object -First 1 -ExpandProperty FullName

if (-not $rclonePath) {
  exit 13
}

$arguments = @(
  "mount",
  "zurg:",
  "Z:",
  "--config", $rcloneConfig,
  "--cache-dir", $cacheRoot,
  "--vfs-cache-mode", "full",
  "--vfs-cache-max-size", "80G",
  "--vfs-cache-min-free-space", "50G",
  "--vfs-cache-max-age", "168h",
  "--vfs-cache-poll-interval", "30s",
  "--vfs-read-chunk-size", "64M",
  "--vfs-read-chunk-size-limit", "1G",
  "--vfs-read-ahead", "256M",
  "--buffer-size", "64M",
  "--dir-cache-time", "10s",
  "--attr-timeout", "1s",
  "--network-mode",
  "--volname", "SaliCinemaZurg",
  "--rc",
  "--rc-addr", "127.0.0.1:5572",
  "--rc-no-auth",
  "--log-file", (Join-Path $logRoot "rclone.log"),
  "--log-level", "INFO",
  "--no-console"
)

Start-Process `
  -FilePath $rclonePath `
  -ArgumentList $arguments `
  -WorkingDirectory $bridgeRoot `
  -WindowStyle Hidden

exit 0
