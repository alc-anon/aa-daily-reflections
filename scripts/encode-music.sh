#!/usr/bin/env bash
# Re-encodes the background music (docs/media/*.mp3) as AAC (.m4a) with
# Apple's encoder (qaac, on Windows), next to the originals, which are left
# untouched.
#
#   scripts/encode-music.sh                  # every track in docs/media
#   scripts/encode-music.sh docs/media/a.mp3 # just these
#
# Settings (environment variables):
#   QAAC=qaac64.exe  The qaac executable (on the Windows PATH, or a path to it).
#                    It needs Apple's CoreAudio libraries (from iTunes, or set
#                    up next to it with qaac's makeportable script).
#   TVBR=73          qaac's true VBR quality, 0-127. 73 averages ~145 kbps on
#                    typical music; this calm music needs less, so it comes out
#                    lower. Raise it (e.g. 82, 91) if you hear any difference.
#   TARGET=-23       Loudness every track is brought to, in LUFS. Pure gain, no
#                    compression or limiting. -23 leaves every current track at
#                    least 1 dB below clipping. TARGET= (empty) keeps levels as is.
#   OUT_DIR=...      Where to write (default: next to each source). Use a scratch
#                    folder to audition settings.
#   SPECTRO=dir      Also write source and encoded spectrograms (PNG) to this folder.
#
# Why these choices:
# - AAC-LC in MP4 plays in every current browser, including all Safari/iOS
#   versions, and Apple's encoder is the best AAC encoder there is.
# - ffmpeg decodes and applies the gain in 32-bit float and hands qaac raw
#   float samples, so turning a track up can't clip and nothing is rounded to
#   16 bits on the way. The sample rate is kept (AAC supports 44.1/48 kHz).
# - qaac records the encoder's delay and padding (both iTunSMPB and the
#   standard MP4 edit list), so players trim them and the loop gets no added
#   silence. It also puts the file's index at the start.
set -euo pipefail

QAAC=${QAAC:-qaac64.exe}
TVBR=${TVBR:-73}
TARGET=${TARGET--23}
OUT_DIR=${OUT_DIR:-}
SPECTRO=${SPECTRO:-}

cd "$(dirname "$0")/.."
if [ $# -eq 0 ]; then set -- docs/media/*.mp3; fi
[ -n "$OUT_DIR" ] && mkdir -p "$OUT_DIR"

# Prints "<integrated LUFS> <true peak dBTP>".
measure() {
  ffmpeg -hide_banner -nostats -i "$1" -af ebur128=peak=true:framelog=quiet -f null - 2>&1 |
    awk '/^ *I:/ { i = $2 } /^ *Peak:/ { p = $2 } END { print i, p }'
}

# probe <entry> <file>, e.g. probe stream=sample_rate a.mp3
probe() { ffprobe -v error -select_streams a:0 -show_entries "$1" -of csv=p=0 "$2"; }

total_in=0 total_out=0
printf '%-48s %6s %6s %6s %6s %5s %6s %6s\n' track LUFS gain peak LUFS kbps 'MB in' 'MB out'

for src in "$@"; do
  name=$(basename "$src" .mp3)
  out=${OUT_DIR:-$(dirname "$src")}/$name.m4a

  read -r lufs peak < <(measure "$src")
  gain=0
  if [ -n "$TARGET" ]; then gain=$(awk -v t="$TARGET" -v i="$lufs" 'BEGIN { printf "%.2f", t - i }'); fi
  new_peak=$(awk -v p="$peak" -v g="$gain" 'BEGIN { printf "%.1f", p + g }')

  ffmpeg -hide_banner -v error -i "$src" -vn -af "volume=${gain}dB" -c:a pcm_f32le -f f32le - |
    "$QAAC" --silent --raw --raw-format F32L \
      --raw-rate "$(probe stream=sample_rate "$src")" --raw-channels "$(probe stream=channels "$src")" \
      --tvbr "$TVBR" --quality 2 --gapless-mode 2 -o "$(wslpath -w "$out")" -

  # Check the result: loudness as intended, same length (within one frame).
  read -r out_lufs _ < <(measure "$out")
  drift=$(awk -v a="$(probe format=duration "$src")" -v b="$(probe format=duration "$out")" \
    'BEGIN { d = a - b; print ((d < 0 ? -d : d) > 0.03) }')
  in_size=$(stat -c%s "$src") out_size=$(stat -c%s "$out")
  total_in=$((total_in + in_size)) total_out=$((total_out + out_size))

  printf '%-48s %6s %6s %6s %6s %5d %6.1f %6.1f\n' "$name" "$lufs" "$gain" "$new_peak" "$out_lufs" \
    "$(($(probe format=bit_rate "$out") / 1000))" \
    "$(awk -v s="$in_size" 'BEGIN { print s / 1e6 }')" "$(awk -v s="$out_size" 'BEGIN { print s / 1e6 }')"
  if awk -v p="$new_peak" 'BEGIN { exit !(p > -1) }'; then echo "  warning: peak above -1 dBTP, may clip on playback; lower TARGET" >&2; fi
  if [ "$drift" = 1 ]; then echo "  warning: duration differs from the source" >&2; fi

  if [ -n "$SPECTRO" ]; then
    mkdir -p "$SPECTRO"
    for f in "$src" "$out"; do
      ffmpeg -hide_banner -v error -y -i "$f" \
        -lavfi "showspectrumpic=s=1600x600:legend=1:scale=log:fscale=lin" \
        "$SPECTRO/$name.${f##*.}.png"
    done
  fi
done

awk -v a="$total_in" -v b="$total_out" \
  'BEGIN { printf "total: %.1f MB -> %.1f MB (%.0f%% smaller)\n", a / 1e6, b / 1e6, 100 * (1 - b / a) }'
