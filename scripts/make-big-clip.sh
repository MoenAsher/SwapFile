#!/bin/sh
# Makes a big AVCHD-like clip for testing on a phone: 1080i H.264 with AC-3 in 192-byte packets.
#
#   scripts/make-big-clip.sh [size in MB, default 1200] [output file]
#
# Needs desktop ffmpeg. The clip goes on the Desktop, outside the repo. Don't commit it.
set -eu

mb=${1:-1200}
out=${2:-$HOME/Desktop/swapfile-big-test.mts}
case $mb in
  '' | *[!0-9]*) echo "Size must be a whole number of MB, such as 1200." >&2 && exit 1 ;;
esac

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# 20 seconds at a camera's 17 Mbit/s. The noise keeps the encoder from finishing far below that.
ffmpeg -hide_banner -loglevel error -y \
  -f lavfi -i testsrc2=size=1920x1080:rate=50 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 20 \
  -vf "noise=alls=12:allf=t,tinterlace=interleave_top,fieldorder=tff" \
  -c:v libx264 -preset veryfast -b:v 17M -minrate 17M -maxrate 17M -bufsize 17M \
  -x264-params nal-hrd=cbr -pix_fmt yuv420p -flags +ildct+ilme -g 12 \
  -c:a ac3 -b:a 256k -ac 2 -f mpegts -mpegts_m2ts_mode 1 "$work/piece.mts"

# Repeated without encoding again, with running timestamps, until the size is reached.
ffmpeg -hide_banner -loglevel error -y -stream_loop -1 -i "$work/piece.mts" -map 0 -c copy \
  -fs "$((mb * 1000000))" -f mpegts -mpegts_m2ts_mode 1 "$out"

ls -lh "$out"
