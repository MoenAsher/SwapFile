#!/bin/sh
# Saves `ffmpeg -i` logs from desktop ffmpeg (7.1) for the log parser's tests.
# `input` stands in for the name the engine mounts every file under.
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

make() {
  ffmpeg -hide_banner -loglevel error -y "$@"
}
# $1: log name, $2: file to describe
save() {
  cp "$2" "$work/input"
  (cd "$work" && ffmpeg -hide_banner -i input 2>&1 || true) >"$1.log"
}
source="-f lavfi -i testsrc2=size=640x360:rate=30 -f lavfi -i sine=frequency=440 -t 1 -pix_fmt yuv420p"

save h264-aac ../clip.mp4
save hevc-aac ../hevc.mp4
save h264-ac3-interlaced-top ../sample.mts

# $source is several arguments on purpose.
make $source -c:v libx264 -x264-params bff=1 -flags +ildct+ilme -field_order bb -c:a ac3 -ac 6 -f mpegts "$work/bottom.mts"
save h264-ac3-interlaced-bottom "$work/bottom.mts"

make -f lavfi -i testsrc2=size=640x360:rate=30000/1001 -t 1 -pix_fmt yuv420p -c:v libx264 "$work/silent.mp4"
save no-sound "$work/silent.mp4"

make -f lavfi -i sine=frequency=440 -f lavfi -i testsrc2=size=300x300:rate=1 -t 1 -map 0 -map 1 \
  -frames:v 1 -c:v mjpeg -c:a libmp3lame -ac 2 -disposition:v attached_pic "$work/cover.mp3"
save cover-art "$work/cover.mp3"

make -display_rotation 90 -i ../clip.mp4 -c copy "$work/rotated.mp4"
save rotated "$work/rotated.mp4"
