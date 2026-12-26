// Rebuilds the photo fixtures. Needs ffmpeg and macOS sips (for HEIC encoding).
// The upright photo is 60x80: red top-left, green top-right, blue bottom-left, white
// bottom-right. photo.jpg stores it sideways with EXIF orientation 6, plus GPS, date and
// camera tags, the way a phone held upright does.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import piexif from 'piexifjs'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const ffmpeg = (...args) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args])

const quadrants =
  "geq=r='255*gte(lt(X,30)*lt(Y,40)+gte(X,30)*gte(Y,40),1)':g='255*gte(gte(X,30)*lt(Y,40)+gte(X,30)*gte(Y,40),1)':b='255*gte(Y,40)'"
const source = ['-f', 'lavfi', '-i', `color=black:s=60x80,format=rgb24,${quadrants}`]

ffmpeg(...source, '-vf', 'transpose=2', '-frames:v', '1', '-q:v', '1', '-pix_fmt', 'yuvj444p', 'photo.jpg')
const exif = piexif.dump({
  '0th': {
    [piexif.ImageIFD.Make]: 'TestCam',
    [piexif.ImageIFD.Model]: 'Model 1',
    [piexif.ImageIFD.Orientation]: 6,
  },
  Exif: { [piexif.ExifIFD.DateTimeOriginal]: '2026:05:01 10:20:30' },
  GPS: {
    [piexif.GPSIFD.GPSLatitudeRef]: 'N',
    [piexif.GPSIFD.GPSLatitude]: [[51, 1], [30, 1], [0, 1]],
    [piexif.GPSIFD.GPSLongitudeRef]: 'W',
    [piexif.GPSIFD.GPSLongitude]: [[0, 1], [7, 1], [0, 1]],
  },
})
const jpeg = piexif.insert(exif, readFileSync('photo.jpg', 'latin1'))
writeFileSync('photo.jpg', jpeg, 'latin1')
execFileSync('sips', ['-s', 'format', 'heic', 'photo.jpg', '--out', 'photo.heic'])

// Left half opaque red, right half fully transparent.
ffmpeg('-f', 'lavfi', '-i', "color=red:s=64x64,format=rgba,geq=r=255:g=0:b=0:a='255*lt(X,32)'", '-frames:v', '1', 'transparent.png')
