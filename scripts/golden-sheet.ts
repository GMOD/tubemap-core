// Draws every layout golden that differs from a git revision, old above new,
// in one HTML page to look at before landing a change to how tubes draw:
//   node scripts/golden-sheet.ts [revision, default HEAD] [out, default golden-sheet.html]
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

interface Box {
  xStart: number
  yStart: number
  xEnd: number
  yEnd: number
  id: number
}
interface Drawn extends Box {
  path?: string
}
interface Golden {
  bounds?: { minX: number; maxX: number; minY: number; maxY: number }
  nodes?: {
    x?: number
    y?: number
    pixelWidth?: number
    contentHeight?: number
  }[]
  rectangles?: Box[]
  verticalRectangles?: Box[]
  curves?: Drawn[]
  corners?: Drawn[]
  turns?: Drawn[]
}

const [revision = 'HEAD', out = 'golden-sheet.html'] = process.argv.slice(2)
const dir = 'test/layout-golden'
const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 })

const palette = [
  '#e41a1c',
  '#377eb8',
  '#4daf4a',
  '#984ea3',
  '#ff7f00',
  '#a65628',
  '#f781bf',
  '#999999',
  '#66c2a5',
  '#fc8d62',
  '#8da0cb',
  '#e78ac3',
]
const color = (id: number) => palette[(id % 1_000_000_000) % palette.length]

function svg(golden: Golden) {
  const b = golden.bounds
  const rect = (r: Box) =>
    `<rect x="${r.xStart}" y="${r.yStart}" width="${r.xEnd - r.xStart + 1}" height="${r.yEnd - r.yStart + 1}" fill="${color(r.id)}"/>`
  return b === undefined
    ? '<p>no layout</p>'
    : `<svg viewBox="${b.minX - 10} ${b.minY - 10} ${b.maxX - b.minX + 20} ${b.maxY - b.minY + 20}" width="${2 * (b.maxX - b.minX + 20)}"><g fill-opacity="0.6">${[
        ...(golden.nodes ?? []).flatMap(n =>
          n.x === undefined || n.y === undefined
            ? []
            : [
                `<rect x="${n.x}" y="${n.y}" width="${Math.max(n.pixelWidth ?? 0, 1)}" height="${n.contentHeight ?? 0}" fill="none" stroke="#000" stroke-width="0.5"/>`,
              ],
        ),
        ...(golden.rectangles ?? []).map(rect),
        ...(golden.verticalRectangles ?? []).map(rect),
        ...[
          ...(golden.curves ?? []),
          ...(golden.corners ?? []),
          ...(golden.turns ?? []),
        ].flatMap(c =>
          c.path === undefined
            ? []
            : [`<path d="${c.path}" fill="${color(c.id)}"/>`],
        ),
      ].join('')}</g></svg>`
}

const read = (text: string): Golden => JSON.parse(text)
const changed = git('diff', '--name-only', revision, '--', dir)
  .split('\n')
  .filter(file => file.endsWith('.json') && existsSync(file))
const sections = changed.map(file => {
  const before = git('show', `${revision}:${file}`)
  return `<h2>${file.slice(dir.length + 1, -'.json'.length)}</h2><h3>${revision}</h3>${svg(read(before))}<h3>now</h3>${svg(read(readFileSync(file, 'utf8')))}`
})
const appearance = git('diff', revision, '--', 'test/layout-appearance.txt')
writeFileSync(
  out,
  `<!DOCTYPE html><meta charset="utf-8"><title>Changed goldens</title><style>body{font:14px sans-serif;margin:2em}svg{display:block;max-width:100%;height:auto;border:1px solid #ddd}</style><h1>${changed.length} goldens differ from ${revision}</h1><pre>${appearance.replaceAll('<', '&lt;')}</pre>${sections.join('')}`,
)
console.log(`${changed.length} goldens drawn into ${out}`)
