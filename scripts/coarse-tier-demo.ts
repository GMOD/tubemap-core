// Draws the graphs of test/fixtures/coarse-tier as tube maps in one HTML page,
// each wrapped into rows as text is
//   node scripts/coarse-tier-demo.ts [out, default coarse-tier-demo.html]
import { readFileSync, writeFileSync } from 'node:fs'

import {
  curvePaths,
  forward,
  isReverse,
  flip,
  layoutTubeMap,
  linkTracks,
  nodeOutlinePath,
} from '../src/index.ts'

import type { InputLink, InputTrack } from '../src/index.ts'

interface Graph {
  tier: string
  refName: string
  below: number
  reference: string[]
  nodes: {
    name: string
    refName: string
    start: number
    sequenceLength: number
  }[]
  links: InputLink[]
}

const FIGURES = [
  {
    file: 'human-17q21',
    tab: 'Human 17q21.31',
    note: 'The region of MAPT. The two tubes that turn around are the ends of a 916 kb inversion. The list of changes added to this tier counts it in 40 haplotypes.',
  },
  {
    file: 'human-8p23',
    tab: 'Human 8p23.1',
    note: 'The two tubes that turn around are the ends of a 4.72 Mb inversion. The list of changes added to this tier counts it in 116 haplotypes.',
  },
  { file: 'human-chr17', tab: 'Human chr17', note: '' },
  { file: 'human-chr1', tab: 'Human chr1', note: '' },
  { file: 'mouse-chr6', tab: 'Mouse chr6', note: '' },
  {
    file: 'arabidopsis-chr4',
    tab: 'Arabidopsis Chr4',
    note: 'The tubes that turn around between 1.61 and 2.78 Mb are the ends of a 1.17 Mb inversion.',
  },
]

function bp(n: number) {
  const [size, unit] =
    n >= 1e6 ? [n / 1e6, 'Mb'] : n >= 1e3 ? [n / 1e3, 'kb'] : [n, 'bp']
  return `${Number(size.toPrecision(3)).toLocaleString('en-US')} ${unit}`
}
const at = (n: number) => `${(n / 1e6).toFixed(2)} Mb`
const rounded = (path: string) =>
  path.replaceAll(/-?\d+\.\d+/g, n => String(Math.round(Number(n) * 10) / 10))

function figure({ file, tab, note }: (typeof FIGURES)[number]) {
  const graph: Graph = JSON.parse(
    readFileSync(
      new URL(`../test/fixtures/coarse-tier/${file}.json`, import.meta.url),
      'utf8',
    ),
  )
  const nodeOf = new Map(graph.nodes.map(node => [node.name, node]))
  const onReference = new Set(graph.reference)
  const reference: InputTrack = {
    id: 0,
    name: graph.refName,
    sourceTrackID: 0,
    sequence: graph.reference,
  }
  const tubes = linkTracks(graph.nodes, graph.links, reference)
  const layout = layoutTubeMap(graph.nodes, [reference], tubes, {
    transform: [{ type: 'merge' }],
  })!

  // what a tube does to the reference, from the ends of the nodes it joins
  const describe = (track: InputTrack) => {
    const all = track.sequence.every(
      step => isReverse(step) || !onReference.has(forward(step)),
    )
    const steps = all ? track.sequence.map(flip).toReversed() : track.sequence
    const own = steps
      .map(forward)
      .filter(name => !onReference.has(name))
      .reduce((sum, name) => sum + nodeOf.get(name)!.sequenceLength, 0)
    const [first, last] = [steps[0]!, steps.at(-1)!]
    if (![first, last].every(step => onReference.has(forward(step)))) {
      return {
        kind: 'branch',
        text: `Joins alleles to each other, ${bp(own)} of sequence`,
      }
    }
    const edge = (step: string, end: boolean) => {
      const { start, sequenceLength } = nodeOf.get(forward(step))!
      return end ? start + sequenceLength : start
    }
    const leaves = edge(first, !isReverse(first))
    const lands = edge(last, isReverse(last))
    const where = `${at(Math.min(leaves, lands))} to ${at(Math.max(leaves, lands))}`
    if (isReverse(first) !== isReverse(last)) {
      return {
        kind: 'turn',
        text: `Turns around: joins ${at(leaves)} to ${at(lands)}${own > 0 ? ` through ${bp(own)}` : ''}`,
      }
    }
    const gap = lands - leaves
    return own === 0
      ? gap >= 0
        ? { kind: 'skip', text: `Skips ${bp(gap)}, ${where}` }
        : { kind: 'turn', text: `Reads ${bp(-gap)} again, ${where}` }
      : {
          kind: 'insert',
          text:
            gap > 0
              ? `Puts ${bp(own)} in place of ${bp(gap)}, ${where}`
              : `Adds ${bp(own)} at ${at(leaves)}${gap < 0 ? ` and reads ${bp(-gap)} again` : ''}`,
        }
  }
  const index = new Map(tubes.map((tube, i) => [tube.id, i]))
  const box = (r: {
    xStart: number
    xEnd: number
    yStart: number
    yEnd: number
  }) => `M${r.xStart} ${r.yStart}H${r.xEnd + 1}V${r.yEnd + 1}H${r.xStart}Z`
  const { shapes } = layout
  // [tube, or -1 for the reference, least x, most x, most y, path]
  const extent = (path: string) => {
    const numbers = [...path.matchAll(/-?[\d.]+/g)].map(Number)
    const xs = numbers.filter((_, i) => i % 2 === 0)
    const ys = numbers.filter((_, i) => i % 2 === 1)
    return [xs, ys].map(v => [
      v.reduce((a, b) => Math.min(a, b)),
      v.reduce((a, b) => Math.max(a, b)),
    ])
  }
  const pieces = [
    ...[...shapes.rectangles, ...shapes.verticalRectangles].map(r => [
      index.get(r.id) ?? -1,
      r.xStart,
      r.xEnd + 1,
      r.yEnd + 1,
      box(r),
    ]),
    ...(['haplotype', 'read'] as const)
      .flatMap(type => curvePaths(shapes.curves, type))
      .map(c => [
        index.get(c.id) ?? -1,
        Math.min(c.xStart, c.xEnd),
        Math.max(c.xStart, c.xEnd),
        Math.max(c.yStart, c.yEnd) + c.width,
        c.path!,
      ]),
    ...shapes.corners.map(c => {
      // an H in the path takes one number, so give it the y it runs at
      const [xs, ys] = extent(
        c.path.replaceAll(
          /Q (\S+) (\S+) (\S+) (\S+) H (\S+)/g,
          'Q $1 $2 $3 $4 L $5 $4',
        ),
      )
      return [index.get(c.id) ?? -1, xs![0]!, xs![1]!, ys![1]!, c.path]
    }),
  ].map(([tube, x0, x1, y1, path]) => [
    tube,
    Math.round(x0 as number),
    Math.round(x1 as number),
    Math.round(y1 as number),
    rounded(path as string),
  ])
  const placed = layout.nodes.filter(node => node.order >= 0)
  const kinds = tubes.map(describe)
  const count = (kind: string) => kinds.filter(k => k.kind === kind).length
  const span = graph.reference.map(name => nodeOf.get(name)!)
  const contig = graph.refName.split('#').at(-1)!
  const [from, to] = [
    span[0]!.start,
    span.at(-1)!.start + span.at(-1)!.sequenceLength,
  ]
  return {
    id: file,
    tab,
    title: `${contig}, ${at(from)} to ${at(to)}`,
    note,
    below: bp(graph.below),
    tier: graph.tier,
    counts: [
      [count('skip'), 'skip reference'],
      [count('insert'), 'bring sequence'],
      [count('turn'), 'turn around or repeat'],
      [count('branch'), 'join alleles'],
    ].filter(([n]) => n !== 0),
    bounds: Object.values(layout.bounds).map(Math.round),
    tubes: kinds.map(({ kind, text }) => [kind, text]),
    pieces,
    nodes: placed.map(node => {
      const { sequenceLength, start } = nodeOf.get(node.name)!
      const isReference = onReference.has(node.name)
      return [
        Math.round(node.x),
        node.pixelWidth,
        Math.round(node.y + node.contentHeight + 10),
        isReference ? start : -1,
        `${bp(isReference ? node.sequenceLength : sequenceLength)} ${isReference ? `of ${contig} from ${at(start)}` : `from ${nodeOf.get(node.name)!.refName}`}`,
        rounded(nodeOutlinePath(node)),
      ]
    }),
  }
}

const figures = FIGURES.map(figure)
const out = process.argv[2] ?? 'coarse-tier-demo.html'
const data = JSON.stringify(figures).replaceAll('<', String.raw`\u003c`)
writeFileSync(
  out,
  readFileSync(
    new URL('coarse-tier-demo.html', import.meta.url),
    'utf8',
  ).replace('/* figures */ []', () => data),
)
for (const { id, bounds, tubes, nodes } of figures) {
  console.log(
    `${id}: ${nodes.length} boxes, ${tubes.length} tubes, ${bounds[1]! - bounds[0]!} x ${bounds[3]! - bounds[2]!} px`,
  )
}
console.log(`${out}, ${(data.length / 1024).toFixed(0)} KB of figures`)
