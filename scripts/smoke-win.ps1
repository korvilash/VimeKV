$ErrorActionPreference = 'Stop'
$root = Join-Path $env:RUNNER_TEMP 'SimpleStreamCheck'
$setup = (Resolve-Path 'dist/SimpleStream-Setup.exe').Path
# NSIS requiere que /D sea el último argumento.
$install = Start-Process -FilePath $setup -ArgumentList "/S /D=$root" -PassThru -Wait
if ($install.ExitCode -ne 0) { throw "NSIS devolvió $($install.ExitCode)" }
$env:SIMPLESTREAM_DATA = Join-Path $env:RUNNER_TEMP 'SimpleStreamData'
$video = Join-Path $env:RUNNER_TEMP 'Test.mp4'
& "$root\resources\tools\ffmpeg.exe" -v error -f lavfi -i testsrc2=size=160x90:duration=1 -c:v libx264 -y $video
if ($LASTEXITCODE -ne 0) { throw 'Fallo de FFmpeg' }
& "$root\resources\tools\ffprobe.exe" -v error -show_entries stream=codec_name $video
if ($LASTEXITCODE -ne 0) { throw 'Fallo de ffprobe' }
$app = Start-Process -FilePath "$root\SimpleStream.exe" -PassThru
try {
  for ($i = 0; $i -lt 30; $i++) {
    if ($app.HasExited) { throw 'La aplicación terminó antes de responder' }
    try { $health = Invoke-RestMethod 'http://127.0.0.1:4789/health' -TimeoutSec 2 } catch { $health = $null }
    if ($health.ok) { break }
    Start-Sleep -Seconds 1
  }
  if (!$health.ok) { throw 'El servidor no respondió' }
  if (!(Test-Path "$env:SIMPLESTREAM_DATA\library.sqlite")) { throw 'No se creó la base de datos' }
  Write-Output 'OK: NSIS, FFmpeg, ffprobe, arranque de Electron, SQLite y /health'
} finally {
  if (!$app.HasExited) { Stop-Process -Id $app.Id -Force }
}
