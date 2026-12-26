#!/bin/sh
# Rebuilds the AVCHD fixtures (spec §12) with desktop ffmpeg.
set -eu
cd "$(dirname "$0")"

avchd() {
  ffmpeg -hide_banner -loglevel error -y \
    -f lavfi -i testsrc2=size=1920x1080:rate=25 -f lavfi -i sine=frequency=440 -t 3 \
    -c:v libx264 -b:v 3M -maxrate 4M -bufsize 4M -flags +ildct+ilme -c:a ac3 \
    -f mpegts "$@"
}

avchd -mpegts_m2ts_mode 1 sample.mts # 192-byte packets, as cameras write them
avchd -mpegts_m2ts_mode 0 sample-188.mts # plain 188-byte transport stream

# Phone-style clips, sound already AAC. The HEVC one is tagged hev1, which iOS won't play.
phone() {
  ffmpeg -hide_banner -loglevel error -y \
    -f lavfi -i testsrc2=size=640x360:rate=30 -f lavfi -i sine=frequency=440 -t 2 \
    -pix_fmt yuv420p "$@"
}

phone -c:v libx264 -crf 30 -c:a aac clip.mp4
phone -c:v libx265 -crf 34 -x265-params log-level=error -tag:v hev1 -c:a aac hevc.mp4

# Really combed: each frame weaves two moments of a moving picture, so only yadif can undo it.
ffmpeg -hide_banner -loglevel error -y \
  -f lavfi -i testsrc=size=640x360:rate=50 -f lavfi -i sine=frequency=440 -t 1 \
  -vf scroll=horizontal=0.008,tinterlace=interleave_top,fieldorder=tff \
  -c:v libx264 -crf 28 -flags +ildct+ilme -c:a ac3 -f mpegts -mpegts_m2ts_mode 1 combed.mts
