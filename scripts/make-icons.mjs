// Renders the app's icons from the favicon, which we drew. Run it after changing that file.
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const favicon = readFileSync('public/icons/favicon.svg', 'utf8')
// Colour to the edges, for systems that cut their own shape. The mark is well inside the middle
// 80% that a maskable icon is sure to keep.
const square = favicon.replace(' rx="4"', '')

const ICONS = [
  ['icon-192', 192, favicon],
  ['icon-512', 512, favicon],
  ['maskable-192', 192, square],
  ['maskable-512', 512, square],
  ['apple-touch-icon', 180, square],
]

const browser = await chromium.launch()
const page = await browser.newPage()
for (const [name, size, svg] of ICONS) {
  await page.setViewportSize({ width: size, height: size })
  const sized = svg.replace('<svg ', `<svg width="${size}" height="${size}" `)
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${sized}`)
  // Only the rounded icons have anything see-through.
  writeFileSync(
    `public/icons/${name}.png`,
    await page.screenshot({ omitBackground: svg === favicon }),
  )
}
await browser.close()
