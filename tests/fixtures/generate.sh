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
