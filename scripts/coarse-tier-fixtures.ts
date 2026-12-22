// Writes test/fixtures/coarse-tier, the graphs scripts/coarse-tier-demo.ts
// draws: windows of the coarse tiers jbrowse.org hosts, and whole chromosomes of
// them folded again at a larger size
//   node scripts/coarse-tier-fixtures.ts
// needs tabix, and gfa-to-tabix on PATH or named by GFA_TO_TABIX
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

interface Figure {
  file: string
  tier: string
  refName: string
  // a window of the tier as it is, or the whole sequence folded again
  window?: [number, number]
  below?: number
}

const HOST = 'https://jbrowse.org/demos'
const HUMAN = `${HOST}/hprc/hprc-v2.1-mc-grch38.joined.fold10000.graph.bed.gz`
const MOUSE = `${HOST}/mouse_pangenome/mouse-mm39-minigraph.joined.fold10000.graph.bed.gz`
const ARABIDOPSIS = `${HOST}/arabidopsis_pangenome/arabidopsis-tair10-mc.joined.fold10000.graph.bed.gz`
const FIGURES: Figure[] = [
  {
    file: 'human-17q21',
    tier: HUMAN,
    refName: 'GRCh38#0#chr17',
    window: [45_000_000, 47_500_000],
  },
  {
    file: 'human-8p23',
    tier: HUMAN,
    refName: 'GRCh38#0#chr8',
    window: [6_500_000, 13_000_000],
  },
  {
    file: 'human-chr1',
    tier: HUMAN,
    refName: 'GRCh38#0#chr1',
    below: 100_000,
  },
  {
    file: 'human-chr17',
    tier: HUMAN,
    refName: 'GRCh38#0#chr17',
    below: 100_000,
  },
  {
    file: 'mouse-chr6',
    tier: MOUSE,
    refName: 'mm39#0#chr6',
    below: 100_000,
  },
  {
    file: 'arabidopsis-chr4',
    tier: ARABIDOPSIS,
    refName: 'TAIR10#0#Chr4',
    below: 50_000,
  },
]

const FOLD = process.env.GFA_TO_TABIX ?? 'gfa-to-tabix'
const out = new URL('../test/fixtures/coarse-tier/', import.meta.url)
const scratch = mkdtempSync(join(tmpdir(), 'coarse-tier-'))
const run = (command: string, args: string[]) =>
  execFileSync(command, args, {
    cwd: scratch,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: ['ignore', 'pipe', 'ignore'],
  })

interface Segment {
  name: string
  refName: string
  start: number
  sequenceLength: number
  rank: number
}

// The nodes and links of a tier's rows, a node that only links name included
function graphOf(rows: string) {
  const nodes = new Map<string, Segment>()
  const links = new Map<string, { source: string; target: string }>()
  const add = (name: string, [refName, start, end]: string[], rank: string) => {
    nodes.set(name, {
      name,
      refName: refName!,
      start: Number(start),
      sequenceLength: Number(end) - Number(start),
      rank: Number(rank),
    })
  }
  const step = (end: string) =>
    `${end.endsWith('-') ? '-' : ''}${end.slice(0, -1)}`
  for (const row of rows.trim().split('\n')) {
    const cells = row.split('\t')
    if (cells[3] === 'N') {
      add(cells[4]!, cells.slice(6, 9), cells[5]!)
    } else {
      add(cells[4]!.slice(0, -1), cells.slice(6, 9), cells[9]!)
      add(cells[5]!.slice(0, -1), cells.slice(10, 13), cells[13]!)
      const link = { source: step(cells[4]!), target: step(cells[5]!) }
      links.set(`${link.source}\t${link.target}`, link)
    }
  }
  return { nodes: [...nodes.values()], links: [...links.values()] }
}

function rgfaOf({ nodes, links }: ReturnType<typeof graphOf>) {
  const end = (step: string) =>
    step.startsWith('-') ? `${step.slice(1)}\t-` : `${step}\t+`
  return [
    ...nodes.map(
      n =>
        `S\t${n.name}\t*\tLN:i:${n.sequenceLength}\tSN:Z:${n.refName}\tSO:i:${n.start}\tSR:i:${n.rank}`,
    ),
    ...links.map(l => `L\t${end(l.source)}\t${end(l.target)}\t0M`),
    '',
  ].join('\n')
}

mkdirSync(out, { recursive: true })
for (const { file, tier, refName, window, below } of FIGURES) {
  const region = window ? `${refName}:${window[0] + 1}-${window[1]}` : refName
  let graph = graphOf(run('tabix', [tier, region]))
  if (below !== undefined) {
    writeFileSync(join(scratch, `${file}.gfa`), rgfaOf(graph))
    run(FOLD, ['fold', `${file}.gfa`, '--below', String(below), '-o', file])
    graph = graphOf(run('tabix', [`${file}.graph.bed.gz`, refName]))
  }
  // the reference runs on from node to node; one a link reaches past a gap in
  // that, outside the window, is left out with its links
  const backbone = graph.nodes
    .filter(node => node.rank === 0 && node.refName === refName)
    .sort((a, b) => a.start - b.start)
  const middle = window ? (window[0] + window[1]) / 2 : 0
  const at = backbone.findIndex(n => n.start + n.sequenceLength > middle)
  const joined = (i: number) =>
    backbone[i]!.start + backbone[i]!.sequenceLength === backbone[i + 1]?.start
  let first = at
  let last = at
  while (first > 0 && joined(first - 1)) {
    first -= 1
  }
  while (joined(last)) {
    last += 1
  }
  const reference = backbone.slice(first, last + 1).map(node => node.name)
  const outside = new Set(
    backbone.map(node => node.name).filter(name => !reference.includes(name)),
  )
  const kept = (step: string) => !outside.has(step.replace('-', ''))
  const links = graph.links.filter(l => kept(l.source) && kept(l.target))
  const nodes = graph.nodes
    .filter(node => kept(node.name))
    .map(({ rank: _, ...node }) => node)
  const rows = (items: object[]) =>
    items.map(item => `    ${JSON.stringify(item)}`).join(',\n')
  writeFileSync(
    new URL(`${file}.json`, out),
    `{\n  "tier": ${JSON.stringify(tier)},\n  "refName": ${JSON.stringify(refName)},\n  "below": ${below ?? 10_000},\n  "reference": ${JSON.stringify(reference)},\n  "nodes": [\n${rows(nodes)}\n  ],\n  "links": [\n${rows(links)}\n  ]\n}\n`,
  )
  console.log(
    `${file}: ${nodes.length} nodes, ${reference.length} on the reference, ${links.length} links, ${outside.size} left out`,
  )
}
rmSync(scratch, { recursive: true })
