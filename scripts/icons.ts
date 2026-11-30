// Regenerates the app icons from one drawing. Run after changing the brand mark: npm run icons
import { mkdirSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { BRAND } from '../shared/brand.ts'

const mark = (pad: number, bg: string | null) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${bg ? `<rect width="100" height="100" fill="${bg}"/>` : ''}
<g transform="translate(${pad} ${pad}) scale(${(100 - pad * 2) / 100})" fill="none"><circle cx="50" cy="50" r="48" fill="${BRAND.black}"/><circle cx="50" cy="50" r="36" stroke="#fff" stroke-width="5"/><circle cx="50" cy="50" r="24" stroke="${BRAND.gold}" stroke-width="6"/><circle cx="50" cy="50" r="10" fill="${BRAND.gold}"/></g></svg>`
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" stroke="#fff"><circle cx="50" cy="50" r="44" stroke-width="8"/><circle cx="50" cy="50" r="26" stroke-width="8"/><circle cx="50" cy="50" r="10" fill="#fff" stroke="none"/></svg>`
const out = 'web/public/icons/'
mkdirSync(out, { recursive: true })
writeFileSync(out + 'icon.svg', mark(0, null))
const png = (svg: string, size: number, name: string) => sharp(Buffer.from(svg), { density: 400 }).resize(size, size).png().toFile(out + name)
await Promise.all([
  png(mark(10, BRAND.gold), 192, 'icon-192.png'), png(mark(10, BRAND.gold), 512, 'icon-512.png'), png(mark(20, BRAND.gold), 512, 'maskable-512.png'),
  png(mark(12, BRAND.gold), 180, 'apple-180.png'), png(badge, 96, 'badge-96.png'),
])
console.log('Icons written to', out)
