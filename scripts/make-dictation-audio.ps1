# Windows-only: run with powershell.exe (Windows PowerShell 5.1), not pwsh.
# The content JSON is the source of truth. One whole-exercise WAV is carved into
# segments; the temporary per-item files are removed and never shipped.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$content = Get-Content -Raw -Encoding UTF8 'content/b1-preliminary/listening-dictation-001.json' | ConvertFrom-Json
$dir = Join-Path (Get-Location) 'local-assets/audio'
New-Item -ItemType Directory -Force $dir | Out-Null
$outPath = Join-Path $dir 'dictation-001.wav'
$timingPath = Join-Path $dir 'dictation-001.timing.json'
$segments = @(); $parts = @(); $format = $null; $totalBytes = 0; $tempFiles = @()
try {
  foreach ($item in $content.items) {
    $transcript = $item.transcript.Trim()
    $temp = [System.IO.Path]::GetTempFileName(); $tempFiles += $temp
    $synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
    try { $synth.Rate = -1; $synth.SetOutputToWaveFile($temp); $synth.Speak($transcript) } finally { $synth.Dispose() }
    $bytes = [System.IO.File]::ReadAllBytes($temp)
    if ([Text.Encoding]::ASCII.GetString($bytes,0,4) -ne 'RIFF' -or [Text.Encoding]::ASCII.GetString($bytes,8,4) -ne 'WAVE') { throw 'Invalid WAV' }
    $offset = 12; $part = $null; $fmt = $null
    while ($offset + 8 -le $bytes.Length) {
      $name = [Text.Encoding]::ASCII.GetString($bytes,$offset,4); $size = [BitConverter]::ToUInt32($bytes,$offset+4); $start = $offset + 8
      if ($start + $size -gt $bytes.Length) { throw 'Truncated WAV' }
      if ($name -eq 'fmt ') { $fmt = New-Object byte[] 16; [Array]::Copy($bytes,$start,$fmt,0,16) }
      if ($name -eq 'data') { $part = New-Object byte[] $size; [Array]::Copy($bytes,$start,$part,0,$size) }
      $offset = $start + $size + ($size % 2)
    }
    if ($null -eq $fmt -or $null -eq $part) { throw 'WAV missing format or data' }
    if ($null -eq $format) { $format = $fmt } elseif ([Convert]::ToBase64String($fmt) -ne [Convert]::ToBase64String($format)) { throw 'WAV format mismatch' }
    $rate = [BitConverter]::ToUInt32($format,8)
    $startMs = [math]::Round($totalBytes / $rate * 1000)
    $totalBytes += $part.Length; $endMs = [math]::Round($totalBytes / $rate * 1000)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $digest = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($transcript)) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
    $segments += @{ position = $item.position; startMs = $startMs; endMs = $endMs; transcriptSha256 = $digest }
    $parts += ,$part
  }
  $stream = [IO.File]::Create($outPath); $writer = [IO.BinaryWriter]::new($stream)
  try {
    $writer.Write([Text.Encoding]::ASCII.GetBytes('RIFF')); $writer.Write([uint32](36 + $totalBytes)); $writer.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt ')); $writer.Write([uint32]16); $writer.Write($format)
    $writer.Write([Text.Encoding]::ASCII.GetBytes('data')); $writer.Write([uint32]$totalBytes)
    foreach ($part in $parts) { $writer.Write($part) }
  } finally { $writer.Dispose(); $stream.Dispose() }
  ConvertTo-Json -InputObject @($segments) | Set-Content -Encoding UTF8 $timingPath
} finally { foreach ($temp in $tempFiles) { Remove-Item -Force -ErrorAction SilentlyContinue $temp } }
Write-Host "Generated $outPath and $timingPath"
