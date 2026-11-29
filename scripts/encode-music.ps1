<#
.SYNOPSIS
Re-encodes the background music (docs\media\*.mp3) as AAC (.m4a) with Apple's
encoder (qaac), next to the originals, which are left untouched.

.DESCRIPTION
Needs ffmpeg, ffprobe and qaac64 on the PATH. qaac also needs Apple's CoreAudio
libraries (from iTunes, or set up next to it with qaac's makeportable script).

Why these choices:
- AAC-LC in MP4 plays in every current browser, including all Safari/iOS
  versions, and Apple's encoder is the best AAC encoder there is.
- Every track is brought to the same loudness by plain gain (no compression or
  limiting). -23 LUFS leaves every current track at least 1 dB below clipping.
- ffmpeg decodes and applies the gain in 32-bit float and hands qaac a float
  WAV, so turning a track up can't clip and nothing is rounded to 16 bits on
  the way. The sample rate is kept (AAC supports 44.1/48 kHz).
- qaac records the encoder's delay and padding (both iTunSMPB and the standard
  MP4 edit list), so players trim them and the loop gets no added silence. It
  also puts the file's index at the start.

.PARAMETER Path
MP3 files to encode (wildcards allowed). Default: every track in docs\media.

.PARAMETER Tvbr
qaac's true VBR quality, 0-127. 73 averages ~145 kbps on typical music; this
calm music needs less, so it comes out lower. Raise it (e.g. 82, 91) if you
hear any difference.

.PARAMETER Target
Loudness every track is brought to, in LUFS.

.PARAMETER KeepLevels
Don't change the tracks' loudness.

.PARAMETER OutDir
Where to write (default: next to each source). Use a scratch folder to
audition settings.

.PARAMETER Spectro
Also write source and encoded spectrograms (PNG) to this folder.

.EXAMPLE
.\scripts\encode-music.ps1
Encodes every track in docs\media.

.EXAMPLE
.\scripts\encode-music.ps1 clip.mp3 -Tvbr 82 -OutDir test -Spectro test\spectro
Tries a higher quality on one clip, in a scratch folder.

.NOTES
If scripts are blocked:
powershell -ExecutionPolicy Bypass -File scripts\encode-music.ps1
#>
param(
  [Parameter(Position = 0, ValueFromRemainingArguments)] [string[]] $Path,
  [string] $Qaac = 'qaac64',
  [int] $Tvbr = 73,
  [double] $Target = -23,
  [switch] $KeepLevels,
  [string] $OutDir,
  [string] $Spectro
)
$ErrorActionPreference = 'Stop'
$inv = [cultureinfo]::InvariantCulture # ffmpeg wants "1.5", never "1,5"

foreach ($tool in 'ffmpeg', 'ffprobe', $Qaac) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool not found: install it or add it to the PATH" }
}

# Runs a program and returns its output (stdout and stderr) as text. Windows
# PowerShell turns a program's stderr into errors, so it's collected instead.
function Invoke-Native([string] $exe, [string[]] $arguments) {
  $ErrorActionPreference = 'Continue'
  $text = (& $exe @arguments 2>&1 | ForEach-Object { "$_" }) -join "`n"
  if ($LASTEXITCODE -ne 0) { throw "$exe failed (exit code $LASTEXITCODE):`n$text" }
  $text
}

# Integrated loudness (LUFS) and true peak (dBTP).
function Measure-Loudness([string] $file) {
  $log = Invoke-Native ffmpeg @('-hide_banner', '-nostats', '-i', $file,
    '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-')
  $value = { param($label) [double]::Parse(([regex]::Matches($log, "(?m)^\s*${label}:\s+(-?[\d.]+)") |
    Select-Object -Last 1).Groups[1].Value, $inv) }
  [pscustomobject]@{ Lufs = & $value 'I'; Peak = & $value 'Peak' }
}

# e.g. Get-Probe format=duration a.mp3
function Get-Probe([string] $entry, [string] $file) {
  [double]::Parse((Invoke-Native ffprobe @('-v', 'error', '-select_streams', 'a:0',
    '-show_entries', $entry, '-of', 'csv=p=0', $file)).Trim(), $inv)
}

if ($Path) { $Path = $Path | ForEach-Object { (Resolve-Path $_).Path } }
else { $Path = (Get-ChildItem (Join-Path $PSScriptRoot '..\docs\media') -Filter *.mp3).FullName }
if ($OutDir) { $OutDir = (New-Item -ItemType Directory -Force $OutDir).FullName }
if ($Spectro) { $Spectro = (New-Item -ItemType Directory -Force $Spectro).FullName }

$row = '{0,-48} {1,6} {2,6} {3,6} {4,6} {5,5} {6,6} {7,6}'
$row -f 'track', 'LUFS', 'gain', 'peak', 'LUFS', 'kbps', 'MB in', 'MB out'
$totalIn = 0; $totalOut = 0

foreach ($src in $Path) {
  $name = [IO.Path]::GetFileNameWithoutExtension($src)
  $out = Join-Path ($(if ($OutDir) { $OutDir } else { Split-Path $src })) "$name.m4a"
  $wav = Join-Path ([IO.Path]::GetTempPath()) "$name.wav"

  $in = Measure-Loudness $src
  $gain = if ($KeepLevels) { 0 } else { $Target - $in.Lufs }
  $peak = $in.Peak + $gain

  try {
    Invoke-Native ffmpeg @('-hide_banner', '-v', 'error', '-y', '-i', $src, '-vn',
      '-af', "volume=$($gain.ToString('0.00', $inv))dB", '-c:a', 'pcm_f32le', $wav) | Out-Null
    Invoke-Native $Qaac @('--silent', '--tvbr', "$Tvbr", '--quality', '2', '--gapless-mode', '2',
      '-o', $out, $wav) | Out-Null
  } finally {
    Remove-Item -LiteralPath $wav -ErrorAction SilentlyContinue
  }

  # Check the result: loudness as intended, same length (within one frame).
  $result = Measure-Loudness $out
  $drift = [math]::Abs((Get-Probe format=duration $src) - (Get-Probe format=duration $out))
  $inSize = (Get-Item -LiteralPath $src).Length
  $outSize = (Get-Item -LiteralPath $out).Length
  $totalIn += $inSize; $totalOut += $outSize

  $row -f $name, $in.Lufs.ToString('0.0'), $gain.ToString('0.0'), $peak.ToString('0.0'),
    $result.Lufs.ToString('0.0'), ((Get-Probe format=bit_rate $out) / 1000).ToString('0'),
    ($inSize / 1e6).ToString('0.0'), ($outSize / 1e6).ToString('0.0')
  if ($peak -gt -1) { Write-Warning "$name peaks above -1 dBTP and may clip on playback; lower -Target" }
  if ($drift -gt 0.03) { Write-Warning "$name's duration differs from the source by $drift s" }

  if ($Spectro) {
    foreach ($f in $src, $out) {
      Invoke-Native ffmpeg @('-hide_banner', '-v', 'error', '-y', '-i', $f,
        '-lavfi', 'showspectrumpic=s=1600x600:legend=1:scale=log:fscale=lin',
        (Join-Path $Spectro "$name$([IO.Path]::GetExtension($f)).png")) | Out-Null
    }
  }
}

'total: {0:0.0} MB -> {1:0.0} MB ({2:0}% smaller)' -f ($totalIn / 1e6), ($totalOut / 1e6), (100 * (1 - $totalOut / $totalIn))
