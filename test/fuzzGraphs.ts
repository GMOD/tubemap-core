import type { InputTrack, Mismatch } from '../src/types.ts'

export interface SequencedNode {
  name: string
  seq: string
}

export interface FuzzGraph {
  nodes: SequencedNode[]
  tracks: InputTrack[]
  reads: InputTrack[]
}

export interface GraphOptions {
  inversions: boolean
  cycles: boolean
  islands: boolean
  chimeras: boolean
  readOnlyNodes: boolean
  sources: boolean
  reference: 'plain' | 'reversed' | 'repeated' | 'turned'
  emptyRead: boolean
}

export const optionsOf = (seed: number): GraphOptions => ({
  inversions: seed % 2 === 0,
  cycles: seed % 3 === 0,
  islands: seed % 5 === 0,
  chimeras: seed % 7 === 0,
  readOnlyNodes: seed % 4 === 0,
  sources: seed % 6 === 0,
  reference:
    seed % 11 === 0
      ? 'reversed'
      : seed % 4 === 1
        ? 'repeated'
        : seed % 4 === 3
          ? 'turned'
          : 'plain',
  emptyRead: seed % 9 === 0,
})

const COMPLEMENT = new Map(
  ['AT', 'CG', 'RY', 'KM', 'BV', 'DH', 'ry', 'km', 'bv', 'dh'].flatMap(
    ([a = '', b = '']) => [
      [a, b],
      [b, a],
    ],
  ),
)

export const reverseComplement = (seq: string) =>
  seq
    .split('')
    .toReversed()
    .map(base => COMPLEMENT.get(base) ?? 'N')
    .join('')

export const isTurned = (step: string) => step.startsWith('-')
export const nodeOf = (step: string) => (isTurned(step) ? step.slice(1) : step)
const turned = (step: string) => (isTurned(step) ? step.slice(1) : `-${step}`)
const backToFront = (walk: readonly string[]) => walk.toReversed().map(turned)

function mulberry32(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    const mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    const scrambled =
      (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((scrambled ^ (scrambled >>> 14)) >>> 0) / 4294967296
  }
}

function dice(seed: number) {
  const next = mulberry32(seed)
  const below = (n: number) => Math.floor(next() * n)
  return {
    below,
    chance: (probability: number) => next() < probability,
    pick: <T>(items: readonly T[]) => items[below(items.length)]!,
    bases: (length: number) =>
      Array.from({ length }, () => 'ACGT'[below(4)]).join(''),
  }
}

type Dice = ReturnType<typeof dice>

const AMBIGUITY_CODES = ['R', 'K', 'B', 'D', 'r', 'k', 'b', 'd']

function nodeMaker({ below, chance, bases }: Dice) {
  const nodes: SequencedNode[] = []
  const codes = [...AMBIGUITY_CODES]
  return {
    nodes,
    newNode: () => {
      const code = chance(0.25) ? codes.shift() : undefined
      const name = `n${nodes.length + 1}`
      nodes.push({
        name,
        seq: code ? code.repeat(1 + below(3)) : bases(6 + below(7)),
      })
      return name
    },
  }
}

// each site lists its alleles, the reference's first; [] is a deletion
function sitesOf({ below, chance }: Dice, newNode: () => string) {
  const backbone = 3 + below(6)
  return Array.from({ length: backbone }).flatMap((_, i): string[][][] => [
    [[newNode()]],
    ...(chance(0.3) ? [[[newNode(), newNode()]]] : []),
    ...(i < backbone - 1 && chance(0.6)
      ? [
          [
            [newNode()],
            ...Array.from({ length: 1 + below(2) }, () => {
              const kind = below(20)
              return kind < 5
                ? []
                : kind < 12
                  ? [newNode()]
                  : [newNode(), newNode()]
            }),
          ],
        ]
      : []),
  ])
}

function withStretch(
  { below }: Dice,
  walk: readonly string[],
  rewritten: (stretch: readonly string[]) => readonly string[],
  from = 1,
) {
  const start = from + below(walk.length - 1 - from)
  const end = start + 1 + below(Math.min(3, walk.length - start - 1))
  return [
    ...walk.slice(0, start),
    ...rewritten(walk.slice(start, end)),
    ...walk.slice(end),
  ]
}

function haplotypeWalk(
  roll: Dice,
  sites: readonly string[][][],
  haplotype: number,
  o: GraphOptions,
) {
  const { below, chance, pick } = roll
  const along = sites.flatMap(alleles =>
    haplotype === 0 ? alleles[0]! : pick(alleles),
  )
  const alternate = haplotype > 0
  const long = along.length > 3
  const inverted =
    o.inversions && alternate && long && chance(0.5)
      ? withStretch(roll, along, backToFront)
      : along
  const cycled =
    o.cycles && long && chance(0.5)
      ? withStretch(roll, inverted, stretch => [...stretch, ...stretch], 0)
      : inverted
  const start = below(cycled.length - 1)
  const partial =
    alternate && chance(0.3)
      ? cycled.slice(start, start + 1 + below(cycled.length - start))
      : cycled
  return alternate && chance(0.2) ? backToFront(partial) : partial
}

function referenceWalk(
  { below }: Dice,
  walk: readonly string[],
  kind: GraphOptions['reference'],
) {
  const at = 1 + below(Math.max(1, walk.length - 2))
  return kind === 'reversed'
    ? backToFront(walk)
    : walk.length <= 3 || kind === 'plain'
      ? walk
      : kind === 'repeated'
        ? [...walk.slice(0, at + 1), ...walk.slice(at)]
        : [...walk.slice(0, at), turned(walk[at]!), ...walk.slice(at + 1)]
}

function mismatchesOn({ below, chance }: Dice, from: number, to: number) {
  const room = to - from
  const span = 1 + below(Math.min(2, room))
  const pos = from + below(room - span + 1)
  const kind = below(10)
  const edits: Mismatch[] =
    room < 1 || !chance(0.5)
      ? []
      : kind < 4
        ? [{ type: 'substitution', pos, seq: 'ACGT'.slice(0, span) }]
        : kind < 7
          ? [{ type: 'deletion', pos, length: span }]
          : room < 2
            ? []
            : [
                {
                  type: 'insertion',
                  pos:
                    from > 0 && chance(0.3) ? from : from + 1 + below(room - 1),
                  seq: 'GG',
                },
              ]
  return edits
}

function readOn(
  roll: Dice,
  walk: readonly string[],
  lengthOf: ReadonlyMap<string, number>,
) {
  const { below } = roll
  const length = (step: string) => lengthOf.get(nodeOf(step))!
  const firstNodeOffset = below(length(walk[0]!))
  const finalNodeCoverLength =
    walk.length === 1
      ? firstNodeOffset + 1 + below(length(walk[0]!) - firstNodeOffset)
      : 1 + below(length(walk.at(-1)!))
  return {
    sequence: [...walk],
    firstNodeOffset,
    finalNodeCoverLength,
    sequenceNew: walk.map((nodeName, i) => ({
      nodeName,
      mismatches: mismatchesOn(
        roll,
        i === 0 ? firstNodeOffset : 0,
        i === walk.length - 1 ? finalNodeCoverLength : length(nodeName),
      ),
    })),
  }
}

function readWalk(
  { below, chance, pick }: Dice,
  walks: readonly (readonly string[])[],
  readOnly: readonly string[],
  o: GraphOptions,
) {
  const base = pick(walks)
  const start = below(base.length)
  const along = base.slice(
    start,
    start + 1 + below(Math.min(4, base.length - start)),
  )
  const at = below(along.length + 1)
  const detoured =
    readOnly.length > 0 && chance(0.4)
      ? [...along.slice(0, at), pick(readOnly), ...along.slice(at)]
      : along
  const chimeric =
    o.chimeras && chance(0.2) ? [...detoured, pick(pick(walks))] : detoured
  return chance(0.4) ? backToFront(chimeric) : chimeric
}

export function fuzzGraph(seed: number, o = optionsOf(seed)): FuzzGraph {
  const roll = dice(seed)
  const { below, chance } = roll
  const { nodes, newNode } = nodeMaker(roll)
  const sites = sitesOf(roll, newNode)
  const haplotypes = Array.from({ length: 1 + below(4) }, (_, h) => {
    const walk = haplotypeWalk(roll, sites, h, o)
    return {
      id: h,
      name: h === 0 ? 'ref' : `S${1 + (h % 3)}#${h % 2}#chr1`,
      sequence: h === 0 ? referenceWalk(roll, walk, o.reference) : walk,
      sourceTrackID: 0,
      ...(chance(0.5) ? { count: 1 + below(5) } : {}),
      ...(h === 0 ? { indexOfFirstBase: 100 } : {}),
    }
  })
  const island =
    o.islands && chance(0.5)
      ? [
          {
            id: haplotypes.length,
            name: 'island#1#chr2',
            sequence: [newNode(), newNode()],
            sourceTrackID: 0,
          },
        ]
      : []
  const tracks = [...haplotypes, ...island]
  const walks = tracks.map(track => track.sequence)
  const readOnly = o.readOnlyNodes
    ? Array.from({ length: 1 + below(3) }, newNode)
    : []
  const lengthOf = new Map(nodes.map(node => [node.name, node.seq.length]))
  const reads = Array.from({ length: below(12) }, (_, r): InputTrack => ({
    ...readOn(roll, readWalk(roll, walks, readOnly, o), lengthOf),
    id: 100 + r,
    name: `read${r}`,
    type: 'read',
    sourceTrackID: o.sources ? 1 + below(3) : 1,
    mapping_quality: below(60),
    read_group: chance(0.3) ? null : `g${below(3)}`,
    sample_name: `s${below(2)}`,
    is_secondary: chance(0.05),
  }))
  const empty: InputTrack = {
    id: 999,
    name: 'empty',
    type: 'read',
    sequence: [],
    sourceTrackID: 1,
    sequenceNew: [],
  }
  return {
    nodes,
    tracks: tracks.map(track => ({ ...track, sequence: [...track.sequence] })),
    reads: o.emptyRead ? [...reads, empty] : reads,
  }
}
