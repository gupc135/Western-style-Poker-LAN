<#
.SYNOPSIS
  一键将你自备的 BGM 音频（MP3/FLAC/WAV/M4A）批量压缩为轻量 64kbps 单声道 MP3，
  输出到 web/audio/bgm/ 并自动生成 playlist.json（供网页端与 Android APK 自动优先随机播放）。

.EXAMPLE
  1. 把 3~5 首你自己的荒野大镖客2原声放到 raw-bgm/ 目录
  2. 在项目根目录运行：powershell -ExecutionPolicy Bypass -File scripts/compress-bgm.ps1
#>
param(
  [string]$InputDir = "raw-bgm",
  [string]$OutputDir = "web/audio/bgm",
  [string]$Bitrate = "64k"
)

$ErrorActionPreference = "Stop"
$ffmpeg = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $ffmpeg) {
  Write-Host "[ERROR] 未检测到 ffmpeg，请先安装 ffmpeg（如 winget install Gyan.FFmpeg）后再运行。" -ForegroundColor Red
  exit 1
}

if (-not (Test-Path $InputDir)) {
  New-Item -ItemType Directory -Force -Path $InputDir | Out-Null
  Write-Host "已创建 $InputDir 目录，请把 3~5 首原始音乐放入该目录后重新运行本脚本。" -ForegroundColor Yellow
  exit 0
}

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$files = Get-ChildItem -Path $InputDir -File | Where-Object { $_.Extension -match "\.(mp3|wav|flac|m4a|ogg|opus)$" }
if ($files.Count -eq 0) {
  Write-Host "$InputDir 目录内未找到音频文件。" -ForegroundColor Yellow
  exit 0
}

$tracks = @()
$idx = 1
foreach ($f in $files) {
  $outName = "bgm_{0:D2}.mp3" -f $idx
  $outPath = Join-Path $OutputDir $outName
  Write-Host "[$idx/$($files.Count)] 压缩 $($f.Name) -> $outName ($Bitrate 单声道 32kHz)..."
  & ffmpeg -y -i $f.FullName -vn -ac 1 -ar 32000 -b:a $Bitrate -map_metadata -1 $outPath 2>$null
  $sizeKb = [math]::Round((Get-Item $outPath).Length / 1KB, 1)
  Write-Host "    完成，大小: ${sizeKb} KB" -ForegroundColor Green
  $tracks += [ordered]@{
    title = $f.BaseName
    file  = $outName
  }
  $idx++
}

$playlist = [ordered]@{
  note   = "由 scripts/compress-bgm.ps1 自动生成（轻量压缩音轨）"
  tracks = $tracks
}
$json = $playlist | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText(
  (Join-Path $OutputDir "playlist.json"),
  $json,
  (New-Object System.Text.UTF8Encoding($false))
)
Write-Host "已更新 $OutputDir/playlist.json（共 $($tracks.Count) 首），网页端与重新打包后的 Android APK 将自动随机播放！" -ForegroundColor Cyan
