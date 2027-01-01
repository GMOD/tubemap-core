import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { curvePaths, flattenPath, nodeOutlinePath } from '../src/geometry.ts'
import {
  DEFAULT_CHAR_WIDTH,
  FACET_GAP,
  FACET_LABEL_HEIGHT,
  facetSamples,
  facetWalks,
  facetHoldsRead,
  facetReads,
  flip,
  forward,
  liftedWalkNames,
  getXCoordinateOfBaseWithinNode,
  layoutTopology,
  layoutTubeMap,
  placeFacets,
  placeTubeMap,
  topologySpec,
} from '../src/layout.ts'
import { maxOf, minOf } from '../src/minMax.ts'
import { readMismatches } from '../src/mismatches.ts'
import { COLUMN_GAP } from '../src/spacing.ts'

import type {
  NodeWidth,
  ReadPredicate,
  TubeMapLayout,
  TubeMapSpec,
} from '../src/layout.ts'
import type { InputNode, InputTrack, TrackCurve } from '../src/types.ts'

const readGraph = (file: string) =>
  JSON.parse(
    readFileSync(new URL(`fixtures/${file}`, import.meta.url), 'utf8'),
  ) as { nodes: InputNode[]; tracks: InputTrack[] }

// A SNP bubble: the reference walks 1 2 4, the alternate 1 3 4.
const nodes: InputNode[] = [
  { name: '1', seq: 'ACGT' },
  { name: '2', seq: 'A' },
  { name: '3', seq: 'G' },
  { name: '4', seq: 'TTGCA' },
]
const MERGE: TubeMapSpec['transform'] = [{ type: 'merge' }]

const mappedAtLeast = (gte: number): TubeMapSpec => ({
  reads: { filter: [{ field: 'mapping_quality', gte }] },
})

const tracks: InputTrack[] = [
  { id: 0, name: 'ref', sequence: ['1', '2', '4'], sourceTrackID: 0 },
  { id: 1, name: 'alt', sequence: ['1', '3', '4'], sourceTrackID: 0 },
]

// The same bubble behind an unbranched run a b 1, which merging makes one node
const run: InputNode[] = [
  { name: 'a', seq: 'AC' },
  { name: 'b', seq: 'GT' },
  ...nodes,
]
const runTracks: InputTrack[] = [
  { id: 0, sequence: ['a', 'b', '1', '2', '4'], sourceTrackID: 0 },
  { id: 1, sequence: ['a', 'b', '1', '3', '4'], sourceTrackID: 0 },
]

function expectFiniteGeometry(layout: TubeMapLayout) {
  const { rectangles, curves, turns } = layout.shapes
  for (const shape of [...rectangles, ...curves, ...turns]) {
    const { xStart, xEnd, yStart, yEnd } = shape
    expect([xStart, xEnd, yStart, yEnd].every(Number.isFinite)).toBe(true)
  }
  for (const { path } of turns) {
    expect(path).not.toMatch(/NaN|Infinity/)
  }
  expect(Object.values(layout.bounds).every(Number.isFinite)).toBe(true)
  layout.nodes.forEach(node => {
    if (node.order >= 0) {
      expect(nodeOutlinePath(node)).not.toMatch(/NaN|Infinity/)
    }
  })
}

describe('layoutTubeMap', () => {
  it('puts the two alleles in one column and the flanks either side', () => {
    const layout = layoutTubeMap(nodes, tracks)!
    // flatMap skips the hole at index 0, where map would keep it
    const byName = new Map(layout.nodes.flatMap(n => [[n.name, n] as const]))
    const order = (name: string) => byName.get(name)!.order
    expect(order('1')).toBeLessThan(order('2'))
    expect(order('2')).toBe(order('3'))
    expect(order('3')).toBeLessThan(order('4'))
    expect(byName.get('2')!.y).not.toBe(byName.get('3')!.y)
  })

  // The reference takes the long side of each bubble in a chain, a second
  // haplotype the short side, and a third pushes the chain right with a
  // detour as long as it, so each join is reached at a higher order down
  // each side. Settled one raise at a time, the chain took memory and time
  // with its square and ran the heap out in an HPRC MHC window.
  it('pushes a chain of bubbles right in time with its length', () => {
    const bubbles = 5000
    const chain = Array.from({ length: bubbles }, (_, i) => i + 1)
    const detour = chain.map(i => `d${i}`)
    const names = [
      's',
      'j0',
      ...detour,
      ...chain.flatMap(i => [`a${i}`, `b${i}`, `c${i}`, `j${i}`]),
    ]
    const start = performance.now()
    const topology = layoutTopology(
      names.map(name => ({ name, seq: 'A' })),
      [
        {
          id: 0,
          name: 'ref',
          sequence: [
            's',
            'j0',
            ...chain.flatMap(i => [`b${i}`, `c${i}`, `j${i}`]),
          ],
          sourceTrackID: 0,
        },
        {
          id: 1,
          name: 'alt',
          sequence: ['s', 'j0', ...chain.flatMap(i => [`a${i}`, `j${i}`])],
          sourceTrackID: 0,
        },
        {
          id: 2,
          name: 'detour',
          sequence: ['s', ...detour, 'j0', 'a1', 'j1'],
          sourceTrackID: 0,
        },
      ],
      [],
      { transform: MERGE },
    )!
    expect(performance.now() - start).toBeLessThan(5000)
    expect(topology.maxOrder).toBe(2 * bubbles + 2)
  })

  it('leaves its inputs untouched and repeats itself exactly', () => {
    const before = structuredClone({ nodes, tracks })
    const a = layoutTubeMap(nodes, tracks, [], { transform: MERGE })
    const b = layoutTubeMap(nodes, tracks, [], { transform: MERGE })
    expect({ nodes, tracks }).toEqual(before)
    expect(b).toEqual(a)
  })

  it('lays out tracks that share one array as it does tracks with their own', () => {
    const sequence = ['1', '-2', '4']
    const sequenceNew: InputTrack['sequenceNew'] = [
      {
        nodeName: '4',
        mismatches: [{ type: 'substitution', pos: 1, seq: 'G' }],
      },
    ]
    const walks = [0, 1].map(id => ({ id, sequence, sourceTrackID: 0 }))
    const reads = [10, 11].map(id => ({
      id,
      sequence: ['4'],
      sequenceNew,
      finalNodeCoverLength: 3,
      sourceTrackID: 1,
    }))
    const own = <T>(items: readonly T[]) => items.map(t => structuredClone(t))
    const spec: TubeMapSpec = { transform: MERGE }
    const shared = layoutTubeMap(nodes, walks, reads, spec)!
    expect(shared).toEqual(layoutTubeMap(nodes, own(walks), own(reads), spec))
    expect(shared.shapes.turns).toEqual([])
  })

  it('moves an edit two visits of a read share once for each when their nodes merge', () => {
    const edit = { type: 'substitution' as const, pos: 1, seq: 'G' }
    const layout = layoutTubeMap(
      run,
      runTracks,
      [
        {
          id: 10,
          sequence: ['a', 'b'],
          sequenceNew: ['a', 'b'].map(nodeName => ({
            nodeName,
            mismatches: [edit],
          })),
          finalNodeCoverLength: 2,
          sourceTrackID: 1,
        },
      ],
      { transform: MERGE },
    )!
    expect(
      layout.reads[0]!.sequenceNew!.flatMap(({ mismatches }) =>
        mismatches.map(({ pos }) => pos),
      ),
    ).toEqual([1, 3])
  })

  describe('a node that stands alone', () => {
    // the alternate's own nodes p, gap and q, which merging makes one
    const own: InputNode[] = [
      ...nodes,
      { name: 'p', sequenceLength: 20 },
      { name: 'gap', sequenceLength: 45_000 },
      { name: 'q', sequenceLength: 30 },
    ]
    const sequences = [
      ['1', '2', '4'],
      ['1', 'p', 'gap', 'q', '4'],
    ]
    const drawnBeside = (
      stated: Partial<InputNode>,
      spec: TubeMapSpec = {},
      steps = sequences,
    ) =>
      layoutTubeMap(
        own.map(node => (node.name === 'gap' ? { ...node, ...stated } : node)),
        steps.map((sequence, id) => ({ id, sequence, sourceTrackID: 0 })),
        [],
        { transform: MERGE, ...spec },
      )!
    const offTheReference = (layout: TubeMapLayout) =>
      layout.nodes
        .filter(node => !['1', '2', '4'].includes(node.name))
        .map(node => node.members)

    it('is merged into its neighbors where it states nothing', () => {
      expect(offTheReference(drawnBeside({}))).toContainEqual(['p', 'gap', 'q'])
    })

    it.each([
      ['a box width', { boxWidth: 90 }],
      ['merge: false', { merge: false }],
    ])(
      'keeps apart from them with %s, whichever way it is walked',
      (_, stated) => {
        const apart = expect.arrayContaining([['p'], ['q']])
        const forwards = offTheReference(drawnBeside(stated))
        expect(forwards).toEqual(apart)
        expect(forwards).toContainEqual(['gap'])
        const inverted = drawnBeside(stated, {}, [
          sequences[0]!,
          ['1', '-q', '-gap', '-p', '4'],
        ])
        expect(
          offTheReference(inverted).map(members => members.map(forward)),
        ).toEqual(expect.arrayContaining([['p'], ['gap'], ['q']]))
      },
    )

    it.each<NodeWidth>([
      { scale: { type: 'log' } },
      { scale: { type: 'identity' } },
      { scale: { type: 'linear' } },
      { value: 40 },
    ])('is its box width under %j, its length its own', width => {
      const { nodes: laid, nodeMap } = drawnBeside(
        { boxWidth: 90 },
        { nodes: { encoding: { width } } },
      )
      expect(laid[nodeMap.get('gap')!]).toMatchObject({
        width: 90 / DEFAULT_CHAR_WIDTH,
        pixelWidth: 90,
        sequenceLength: 45_000,
      })
    })

    it.each([
      [0, 0],
      [33.6, 34],
    ])('stated %d px wide is %d', (boxWidth, px) => {
      const { nodes: laid, nodeMap } = drawnBeside({ boxWidth })
      expect(laid[nodeMap.get('gap')!]!.pixelWidth).toBe(px)
    })

    it.each([null, 'no', 0])('is refused merge: %j', merge => {
      expect(() =>
        drawnBeside({ merge } as unknown as Partial<InputNode>),
      ).toThrow(
        `Node gap states merge ${JSON.stringify(merge)}, where it takes true or false`,
      )
    })

    it('is refused a box width that is no size', () => {
      expect(() => drawnBeside({ boxWidth: -1 })).toThrow(
        'Node gap states boxWidth -1, where it takes a number of 0 or more',
      )
    })
  })

  it('lays out the nodes of its own output, which have a hole at 0', () => {
    const first = layoutTubeMap(nodes, tracks)!
    expect(0 in first.nodes).toBe(false)
    expect(layoutTubeMap(first.nodes, tracks)!.shapes.rectangles).toEqual(
      first.shapes.rectangles,
    )
  })

  it('does not let a later call change an earlier result', () => {
    const first = layoutTubeMap(nodes, tracks, [], { transform: MERGE })!
    const snapshot = structuredClone(first.shapes)
    layoutTubeMap(nodes, [tracks[1]!], [], { transform: MERGE })
    expect(first.shapes).toEqual(snapshot)
  })

  it('keys each shape by the id of the track it draws, leaving color out', () => {
    const { rectangles, curves, turns } = layoutTubeMap(nodes, tracks, [], {
      transform: MERGE,
    })!.shapes
    expect(new Set(rectangles.map(r => `${r.name}:${r.id}`))).toEqual(
      new Set(['ref:0', 'alt:1']),
    )
    for (const shape of [...rectangles, ...curves, ...turns]) {
      expect(shape).not.toHaveProperty('color')
    }
  })

  it('names the track on a turn', () => {
    const { turns } = layoutTubeMap(
      nodes,
      [
        tracks[0]!,
        {
          id: 1,
          name: 'loop',
          sequence: ['1', '3', '4', '-3'],
          sourceTrackID: 0,
        },
      ],
      [],
      { transform: MERGE },
    )!.shapes
    expect(turns.length).toBeGreaterThan(0)
    expect(new Set(turns.map(c => `${c.name}:${c.id}`))).toEqual(
      new Set(['loop:1']),
    )
  })

  it('bounds the outermost of two turns', () => {
    const layout = layoutTubeMap(nodes, [
      { id: 0, sequence: ['1', '2', '4', '4', '4'], sourceTrackID: 0 },
    ])!
    expect(layout.shapes.turns).toHaveLength(4)
    const xs = layout.shapes.turns.flatMap(turn =>
      flattenPath(turn.path).map(([x]) => x),
    )
    expect(maxOf(xs)).toBeLessThanOrEqual(layout.bounds.maxX)
    expect(minOf(xs)).toBeGreaterThanOrEqual(layout.bounds.minX)
  })

  it('marks the nodes switched that a reference walking backwards turns', () => {
    const backward: InputTrack[] = [
      { id: 0, sequence: ['-4', '-2', '-1'], sourceTrackID: 0 },
      { id: 1, sequence: ['1', '3', '4'], sourceTrackID: 0 },
    ]
    const switched = (given: InputTrack[]) =>
      layoutTubeMap(nodes, given)!
        .nodes.filter(node => node.switched === true)
        .map(node => `${node.name} ${node.seq}`)
    expect(switched(backward)).toEqual(['1 ACGT', '2 T', '3 C', '4 TGCAA'])
    expect(switched(tracks)).toEqual([])
  })

  it('places nodes that state an x and a y of their own as it does any other', () => {
    const reads: InputTrack[] = [
      { id: 5, name: 'r', sequence: ['1', '3', '4'], sourceTrackID: 1 },
    ]
    const stray: InputNode = { name: 'stray', seq: 'A' }
    const placed = [...nodes, stray].map(node => ({ ...node, x: 9999, y: 0 }))
    expect(layoutTubeMap(placed, [tracks[0]!], reads)).toEqual(
      layoutTubeMap([...nodes, stray], [tracks[0]!], reads),
    )
  })

  it('lays out the nodes, tracks and reads of its own output as it did the first time', () => {
    const reads: InputTrack[] = [
      { id: 5, name: 'r', sequence: ['1', '3', '4'], sourceTrackID: 1 },
    ]
    const banded: TubeMapSpec = {
      tubes: { stat: 'band' },
      reads: { stat: 'band' },
    }
    const first = layoutTubeMap(nodes, tracks, reads)!
    const haplotypes = first.tracks.filter(({ type }) => type !== 'read')
    expect(layoutTubeMap(first.nodes, haplotypes, first.reads)!.shapes).toEqual(
      layoutTubeMap(nodes, haplotypes, reads)!.shapes,
    )
    const wide = first.reads.map(read => ({ ...read, width: 50 }))
    expect(layoutTubeMap(nodes, tracks, wide)!.shapes).toEqual(first.shapes)
    expect(
      layoutTubeMap(first.nodes, haplotypes, wide, banded)!.shapes,
    ).toEqual(layoutTubeMap(nodes, haplotypes, reads, banded)!.shapes)
  })

  it('merges the nodes of its own output, which have a hole at 0', () => {
    const merge = { transform: MERGE }
    const first = layoutTubeMap(run, runTracks)!
    expect(layoutTubeMap(first.nodes, runTracks, [], merge)).toEqual(
      layoutTubeMap(run, runTracks, [], merge),
    )
  })

  it('lays out beside a reverse read whose edits name a node it was not given', () => {
    const read: InputTrack = {
      id: 5,
      name: 'r',
      sequence: ['-4', '-3'],
      sourceTrackID: 1,
      sequenceNew: [{ nodeName: '-9', mismatches: [] }],
    }
    const layout = layoutTubeMap(nodes, tracks, [read])!
    expect(layout.reads.map(({ name }) => name)).toEqual(['r'])
    expect(readMismatches(layout)).toEqual([])
  })

  it('stacks a read that states a haplotypeShare with the reads, not over them as a band', () => {
    const reads = [5, 6, 7].map(id => ({
      id,
      sequence: ['1', '3'],
      sourceTrackID: 1,
    }))
    const stated = reads.map(read =>
      read.id === 7
        ? { ...read, haplotypeShare: { count: 1, total: 2 } }
        : read,
    )
    expect(layoutTubeMap(nodes, tracks, stated)!.shapes).toEqual(
      layoutTubeMap(nodes, tracks, reads)!.shapes,
    )
  })

  it('draws a read through an insertion the same whichever strand it is stored on', () => {
    const inserted = { name: 'x', seq: 'ACGTACGTAC' }
    const ref: InputTrack = {
      id: 0,
      name: 'ref',
      sequence: ['1', '4'],
      sourceTrackID: 0,
    }
    const read = {
      id: 5,
      name: 'r',
      sourceTrackID: 1,
      sequence: ['1', 'x', '4'],
      firstNodeOffset: 1,
      finalNodeCoverLength: 3,
    }
    const turned = {
      ...read,
      sequence: ['-4', '-x', '-1'],
      firstNodeOffset: 2,
      finalNodeCoverLength: 3,
    }
    for (const transform of [[], MERGE]) {
      const lay = (reads: InputTrack[]) =>
        layoutTubeMap([...nodes, inserted], [ref], reads, { transform })!
      expect(lay([read]).shapes.turns).toEqual([])
      expect(lay([turned]).shapes).toEqual(lay([read]).shapes)
      expect(lay([turned]).reads[0]!.is_reverse).toBe(true)
      expect(lay([turned, { ...read, id: 6 }]).shapes.turns).toEqual([])
    }
  })

  it('draws no lane change where a tube of an uneven width keeps its height', () => {
    const { nodes: many, tracks: walks } = readGraph(
      'hprc-chr14-inversion.json',
    )
    const flat = (value: number) =>
      layoutTubeMap(many, walks, [], {
        tubes: { encoding: { strokeWidth: { value } } },
      })!.shapes.curves.filter(
        ({ yStart, yEnd }) => Math.abs(yEnd - yStart) < 1e-6,
      )
    expect(flat(2)).toEqual([])
    expect(flat(2.3)).toEqual([])
  })

  it('lays out a read passed among the haplotypes as one passed among the reads', () => {
    const read: InputTrack = {
      id: 5,
      name: 'r',
      type: 'read',
      sequence: ['b', '1'],
      sourceTrackID: 1,
      firstNodeOffset: 1,
      finalNodeCoverLength: 2,
    }
    const inside = { ...read, id: 6, name: 'inside', sequence: ['b'] }
    const back = { ...read, id: 7, name: 'back', sequence: ['-1', '-b'] }
    for (const transform of [[], MERGE]) {
      const spec = { transform }
      const among = [read, inside, back]
      expect(layoutTubeMap(run, [...runTracks, ...among], [], spec)).toEqual(
        layoutTubeMap(run, runTracks, among, spec),
      )
      // the reference is the first haplotype, wherever a read comes
      expect(layoutTubeMap(run, [...among, ...runTracks], [], spec)).toEqual(
        layoutTubeMap(run, runTracks, among, spec),
      )
    }
    expect(layoutTubeMap(run, [read])).toBeUndefined()
    for (const left of [
      { hidden: true },
      { is_secondary: true },
      { sequence: [] },
    ]) {
      expect(
        layoutTubeMap(run, [...runTracks, { ...read, ...left }])!.reads,
      ).toEqual([])
    }
  })

  it('places reads under the haplotypes that carry them', () => {
    const reads: InputTrack[] = [
      {
        id: 10,
        name: 'r1',
        type: 'read',
        sequence: ['1', '3'],
        sourceTrackID: 1,
        firstNodeOffset: 1,
        finalNodeCoverLength: 1,
        sequenceNew: [
          { nodeName: '1', mismatches: [] },
          { nodeName: '3', mismatches: [] },
        ],
      },
    ]
    const layout = layoutTubeMap(nodes, tracks, reads)!
    expect(layout.reads).toHaveLength(1)
    const start = layout.reads[0]!.path[0]!
    const haplotypesThere = layout.tracks
      .filter(t => t.type === 'haplotype')
      .flatMap(t => t.path.filter(s => s.node === start.node).map(s => s.y!))
    expect(haplotypesThere).toHaveLength(2)
    expect(start.y).toBeGreaterThan(maxOf(haplotypesThere))
  })

  it('takes a track passed among the reads for a read, whatever its type', () => {
    const read: InputTrack = {
      id: 10,
      name: 'r1',
      type: 'read',
      sequence: ['1', '2'],
      sourceTrackID: 1,
      firstNodeOffset: 3,
      finalNodeCoverLength: 1,
      sequenceNew: [
        {
          nodeName: '1',
          mismatches: [{ type: 'substitution', pos: 3, seq: 'A' }],
        },
        { nodeName: '2', mismatches: [] },
      ],
    }
    const { type: _, ...untyped } = read
    const typed = layoutTubeMap(nodes, tracks, [read])!
    expect(typed.shapes.rectangles.some(r => r.type === 'read')).toBe(true)
    expect(readMismatches(typed)).toHaveLength(1)
    expect(layoutTubeMap(nodes, tracks, [untyped])).toEqual(typed)
    expect(
      layoutTubeMap(nodes, tracks, [{ ...read, type: 'haplotype' }]),
    ).toEqual(typed)
  })

  it('draws every tube 15 px where each has a count and none is above 1, and a counted tube 4 px beside one with none', () => {
    const widths = (counts: (number | undefined)[]) =>
      layoutTubeMap(
        nodes,
        tracks.map((track, i) => ({
          ...track,
          ...(counts[i] !== undefined && { count: counts[i] }),
        })),
      )!
        .tracks.toSorted((a, b) => a.id - b.id)
        .map(track => track.width)
    expect(widths([1, 1])).toEqual([15, 15])
    expect(widths([1, 0])).toEqual([15, 15])
    expect(widths([1, undefined])).toEqual([4, 15])
    expect(widths([1, 3])).toEqual([4, 8])
  })

  it('draws tubes as wide as asked', () => {
    const layout = layoutTubeMap(nodes, tracks, [], {
      transform: MERGE,
      tubes: { encoding: { strokeWidth: { value: 6 } } },
    })!
    expect(layout.tracks.map(t => t.width)).toEqual([6, 6])
    const heights = layout.shapes.rectangles.map(r => r.yEnd - r.yStart + 1)
    expect(new Set(heights)).toEqual(new Set([6]))
  })

  it('merges an unbranched run into one node and keeps the hole at index 0', () => {
    const layout = layoutTubeMap(run, runTracks, [], { transform: MERGE })!
    expect(0 in layout.nodes).toBe(false)
    expect(layout.nodes.flatMap(n => [`${n.name}:${n.seq}`])).toEqual([
      'a:ACGTACGT',
      '2:A',
      '3:G',
      '4:TTGCA',
    ])
    expect(layout.tracks.map(t => t.sequence)).toContainEqual(['a', '2', '4'])
  })

  // Turned to face left to right, node 3 follows 2 on the one walk over them
  it('merges a run read on both strands, and says which nodes the box draws', () => {
    const mixed = ['1', '2', '3', '4', '5'].map((name, i) => ({
      name,
      seq: 'ACGTT'.slice(i),
    }))
    const walks: InputTrack[] = [
      { id: 0, sequence: ['1', '5'], sourceTrackID: 0 },
      { id: 1, sequence: ['1', '2', '-3', '4', '5'], sourceTrackID: 0 },
    ]
    const layout = layoutTubeMap(mixed, walks, [], { transform: MERGE })!
    expect(layout.nodes.flatMap(n => [[n.members, n.seq]])).toEqual([
      [['1'], 'ACGTT'],
      [['2', '-3', '4'], 'CGTTAACTT'],
      [['5'], 'T'],
    ])
    expect(layout.maxOrder).toBe(2)
    // the box takes its first node's name, whichever way it is drawn
    const backwards = layoutTubeMap(
      mixed,
      [{ id: 0, sequence: ['-3', '-2'], sourceTrackID: 0 }],
      [],
      { transform: MERGE },
    )!
    expect(
      backwards.nodes.flatMap(n => (n.order >= 0 ? [[n.name, n.members]] : [])),
    ).toEqual([['3', ['-3', '-2']]])
  })

  it('lays out a graph fetched without sequences, switching and merging nodes', () => {
    const bare = run.map(({ name, seq }) => ({
      name,
      sequenceLength: seq!.length,
    }))
    const walks: InputTrack[] = [
      runTracks[0]!,
      { id: 1, sequence: ['a', 'b', '1', '-3', '4'], sourceTrackID: 0 },
    ]
    for (const width of [
      { scale: { type: 'identity' } },
      { scale: { type: 'log' } },
      { field: 'length', scale: { domain: [0, 100], range: [0, 1] } },
      { value: 84 },
    ] satisfies NodeWidth[]) {
      const layout = layoutTubeMap(bare, walks, [], {
        transform: MERGE,
        nodes: { encoding: { width } },
      })!
      const byName = new Map(layout.nodes.flatMap(n => [[n.name, n] as const]))
      expect(byName.get('3')!.switched).toBe(true)
      expect(byName.get('a')!.sequenceLength).toBe(8)
      layout.nodes.forEach(node => {
        expect(node.seq).toBe('')
      })
    }
  })

  it('merges nodes under a read that has no sequenceNew', () => {
    const layout = layoutTubeMap(
      run,
      runTracks,
      [{ id: 10, type: 'read', sequence: ['a', 'b', '1'], sourceTrackID: 1 }],
      { transform: MERGE },
    )!
    expect(layout.reads.map(r => r.sequence)).toEqual([['a']])
  })

  it('merges nodes under a read whose sequenceNew lists only the visits with mismatches', () => {
    const read: InputTrack = {
      id: 9,
      type: 'read',
      sequence: ['a', 'b', '1', '2', '4'],
      sourceTrackID: 1,
      finalNodeCoverLength: 2,
      sequenceNew: [
        {
          nodeName: 'b',
          mismatches: [{ type: 'deletion', pos: 1, length: 1 }],
        },
        {
          nodeName: '4',
          mismatches: [{ type: 'substitution', pos: 0, seq: 'G' }],
        },
      ],
    }
    const base = (layout: TubeMapLayout, name: string, pos: number) =>
      getXCoordinateOfBaseWithinNode(
        layout.nodes[layout.nodeMap.get(name)!]!,
        pos,
      )
    const plain = layoutTubeMap(run, runTracks, [read])!
    expect(readMismatches(plain).map(({ type, x }) => [type, x])).toEqual([
      ['deletion', base(plain, 'b', 1)],
      ['substitution', base(plain, '4', 0)],
    ])
    const merged = layoutTubeMap(run, runTracks, [read], { transform: MERGE })!
    expect(merged.reads[0]!.sequence).toEqual(['a', '2', '4'])
    expect(readMismatches(merged).map(({ type, x }) => [type, x])).toEqual([
      ['deletion', base(merged, 'a', 3)],
      ['substitution', base(merged, '4', 0)],
    ])
  })

  it('merges nodes under a reverse read that has no sequenceNew', () => {
    const layout = layoutTubeMap(
      run,
      runTracks,
      [{ id: 10, type: 'read', sequence: ['-4', '-2'], sourceTrackID: 1 }],
      { transform: MERGE },
    )!
    expect(layout.reads.map(r => [r.sequence, r.is_reverse])).toEqual([
      [['2', '4'], true],
    ])
    expect(layout.reads[0]!.sequenceNew).toBeUndefined()
  })

  it('keeps reads on opposite strands of a switched node apart', () => {
    const layout = layoutTubeMap(
      [
        { name: '1', seq: 'AAAA' },
        { name: '2', seq: 'CCCC' },
        { name: '5', seq: 'GGTT' },
        { name: '3', seq: 'TTTT' },
      ],
      [
        { id: 0, sequence: ['1', '2', '3'], sourceTrackID: 0 },
        { id: 1, sequence: ['1', '-5', '3'], sourceTrackID: 0 },
      ],
      [
        { id: 10, type: 'read', sequence: ['-5'], sourceTrackID: 1 },
        { id: 11, type: 'read', sequence: ['5'], sourceTrackID: 1 },
      ],
      { transform: MERGE },
    )!
    const switched = layout.nodes.filter(n => n.switched === true)
    expect(switched.map(n => n.name)).toEqual(['5'])
    const strand = new Map(layout.reads.map(r => [r.id, r.is_reverse === true]))
    expect(strand).toEqual(
      new Map([
        [10, false],
        [11, true],
      ]),
    )
  })

  it('turns a read flagged reverse around to forward when it walks reverse nodes', () => {
    const layout = layoutTubeMap(
      nodes,
      tracks,
      [
        {
          id: 10,
          type: 'read',
          sequence: ['-4', '-2'],
          sourceTrackID: 1,
          is_reverse: true,
        },
      ],
      { transform: MERGE },
    )!
    expect(layout.reads[0]!.is_reverse).toBe(false)
  })

  it('returns no reads when told not to show them', () => {
    const layout = layoutTubeMap(
      nodes,
      tracks,
      [{ id: 10, type: 'read', sequence: ['1', '3'], sourceTrackID: 1 }],
      { transform: MERGE, reads: { show: false } },
    )!
    expect(layout.reads).toEqual([])
    expect(layout.tracks.map(t => t.type)).toEqual(['haplotype', 'haplotype'])
  })

  it('keeps every read when a track typed read shares no node with the others', () => {
    const layout = layoutTubeMap(
      [...nodes, { name: 'apart', seq: 'TTTT' }],
      [
        tracks[0]!,
        { id: 1, type: 'read', sequence: ['apart'], sourceTrackID: 0 },
      ],
      [
        {
          id: 2,
          name: 'r2',
          type: 'read',
          sequence: ['1', '2'],
          sourceTrackID: 1,
        },
        { id: 3, name: 'r3', type: 'read', sequence: ['4'], sourceTrackID: 1 },
      ],
    )!
    expect(layout.reads.map(r => r.name)).toEqual(['r2', 'r3'])
    expectFiniteGeometry(layout)
  })

  it('keeps a read that only other reads connect to the haplotypes, in whatever order they come', () => {
    const offshoot: InputNode[] = [
      ...nodes,
      { name: 'X', seq: 'ACGT' },
      { name: 'Y', seq: 'ACGT' },
      { name: 'Z', seq: 'ACGT' },
      { name: 'apart', seq: 'ACGT' },
    ]
    const reads: InputTrack[] = [
      { name: 'outer', sequence: ['Y', 'Z'] },
      { name: 'inner', sequence: ['X', 'Y'] },
      { name: 'bridge', sequence: ['4', 'X'] },
      { name: 'lone', sequence: ['apart'] },
    ].map((read, i) => ({
      ...read,
      id: 10 + i,
      type: 'read',
      sourceTrackID: 1,
    }))
    const placed = (given: InputTrack[]) => {
      const layout = layoutTubeMap(offshoot, tracks, given)!
      return {
        reads: layout.reads.map(read => read.name).sort(),
        orders: Object.fromEntries(
          layout.nodes.flatMap(({ name, order }) => [[name, order] as const]),
        ),
      }
    }
    const forward = placed(reads)
    expect(forward.reads).toEqual(['bridge', 'inner', 'outer'])
    expect(forward.orders.apart).toBe(-1)
    expect(forward.orders.Z).toBeGreaterThan(forward.orders.X!)
    expect(placed(reads.toReversed())).toEqual(forward)
  })

  it('names the track and node when a track visits a node it was not given', () => {
    expect(() =>
      layoutTubeMap(
        nodes,
        [
          tracks[0]!,
          { id: 1, name: 'alt', sequence: ['1', '-9', '4'], sourceTrackID: 0 },
        ],
        [],
        { transform: MERGE },
      ),
    ).toThrow('Track alt visits unknown node -9')
  })

  // GRCh38, CHM13 and HG00232#1 through a tandem repeat near LPA, from the
  // HPRC release 2.1 walk file. Placing them moves nodes off some orders, and
  // tracks change lane at those orders.
  it('leaves no order without a node, so a lane change there has an x', () => {
    const { nodes, tracks } = readGraph('lpa-str-empty-orders.json')
    for (const width of [
      { scale: { type: 'identity' } },
      { scale: { type: 'log' } },
    ] satisfies NodeWidth[]) {
      const layout = layoutTubeMap(nodes, tracks, [], {
        transform: MERGE,
        nodes: { encoding: { width } },
      })!
      expectFiniteGeometry(layout)
      for (const { path } of curvePaths(layout.shapes.curves, 'haplotype')) {
        expect(path).not.toMatch(/NaN|undefined/)
      }
      const used = new Set(layout.nodes.map(n => n.order).filter(o => o >= 0))
      expect(used.size).toBe(maxOf(used) + 1)
    }
  })

  describe('small node widths', () => {
    const lengths = [1, 50, 149, 150, 500, 9000, 46000]
    const widthsBy = (width: NodeWidth) => {
      const layout = layoutTubeMap(
        lengths.map(sequenceLength => ({
          name: `${sequenceLength}`,
          sequenceLength,
        })),
        [{ id: 0, sequence: lengths.map(String), sourceTrackID: 0 }],
        [],
        { nodes: { encoding: { width } } },
      )!
      return lengths.map(
        length => layout.nodes[layout.nodeMap.get(`${length}`)!]!.pixelWidth,
      )
    }
    const widths = (basesPerPixel = 100 / 8.401) =>
      widthsBy({
        scale: { type: 'linear', domain: [0, basesPerPixel], range: [0, 1] },
      })

    it('draws a character per 100 bases at 100 bases to a character', () => {
      expect(widths()).toEqual(
        lengths.map(length =>
          Math.max(Math.round((length / 100 - 1) * 8.401), 0),
        ),
      )
      expect(widths()).toEqual([0, 0, 4, 4, 34, 748, 3856])
    })

    it('draws a linear width with neither end stated at 100 bases a character, and an end left out at its default', () => {
      expect(widthsBy({ scale: { type: 'linear' } })).toEqual(widths())
      expect(widthsBy({ scale: { type: 'linear', domain: [0, 100] } })).toEqual(
        widths(),
      )
      expect(
        widthsBy({ scale: { type: 'linear', range: [0, 8.401] } }),
      ).toEqual(widths())
      expect(widthsBy({ scale: { type: 'linear' } })).not.toEqual(
        widthsBy({ scale: { type: 'log' } }),
      )
    })

    it('draws domain bases to range px, a character narrower, and no node below the minimum width', () => {
      expect(widths(50)).toEqual([0, 0, 0, 0, 2, 172, 912])
      const [short, long] = widths(10).slice(-2)
      expect(long! - short!).toBe((46000 - 9000) / 10)
    })
  })

  it('keeps widths from going negative for short or empty nodes and rare haplotypes', () => {
    const withEmpty = [...nodes, { name: 'empty', seq: '' }]
    const throughEmpty: InputTrack[] = [
      { ...tracks[0]!, sequence: ['1', 'empty', '2', '4'] },
      tracks[1]!,
    ]
    for (const width of [
      { scale: { type: 'linear', domain: [0, 100 / 8.401], range: [0, 1] } },
      { scale: { type: 'log' } },
    ] satisfies NodeWidth[]) {
      const layout = layoutTubeMap(withEmpty, throughEmpty, [], {
        nodes: { encoding: { width } },
      })!
      layout.nodes.forEach(node => {
        expect(node.pixelWidth).toBeGreaterThanOrEqual(0)
      })
      expectFiniteGeometry(layout)
    }
    const rare = layoutTubeMap(
      nodes,
      [
        { ...tracks[0]!, count: 0 },
        { ...tracks[1]!, count: 0.2 },
      ],
      [],
      { transform: MERGE },
    )!
    expect(rare.tracks.map(t => t.width)).toEqual([15, 15])
    expectFiniteGeometry(rare)
  })

  describe('an input that would draw nothing finite', () => {
    const read: InputTrack = {
      id: 9,
      name: 'r1',
      type: 'read',
      sequence: ['1', '3'],
      sourceTrackID: 1,
      sequenceNew: [
        { nodeName: '1', mismatches: [{ type: 'substitution', pos: 2 }] },
      ],
    }
    const stating = (field: string, value: unknown): object => ({
      [field]: value,
    })
    const withTrack = (field: string, value: unknown) => () =>
      layoutTubeMap(nodes, [
        tracks[0]!,
        { ...tracks[1]!, ...stating(field, value) },
      ])
    const withRead = (field: string, value: unknown) => () =>
      layoutTubeMap(nodes, tracks, [{ ...read, ...stating(field, value) }])
    const withMismatch = (field: string, value: unknown) => () =>
      layoutTopology(nodes, tracks, [
        {
          ...read,
          sequenceNew: [
            {
              nodeName: '1',
              mismatches: [
                { type: 'deletion', pos: 2, ...stating(field, value) },
              ],
            },
          ],
        },
      ])
    const withNode = (value: unknown) => () =>
      layoutTubeMap(
        [...nodes, { name: 'long', ...stating('sequenceLength', value) }],
        tracks,
      )

    it.each([Number.NaN, Number.POSITIVE_INFINITY, -2, '3', null])(
      'throws naming the track whose count is %j',
      count => {
        expect(withTrack('count', count)).toThrow(
          /^Track alt states count .*, where it takes a number of 0 or more$/,
        )
      },
    )

    it('names the value it does not take as it was given', () => {
      expect(withTrack('count', '3')).toThrow(
        'Track alt states count "3", where it takes a number of 0 or more',
      )
      expect(withTrack('count', Number.NaN)).toThrow(
        'Track alt states count NaN, where it takes a number of 0 or more',
      )
    })

    it('throws naming the node whose length is no length', () => {
      for (const length of [Number.NaN, -5, '10']) {
        expect(withNode(length)).toThrow(
          /^Node long states sequenceLength .*, where it takes a number of 0 or more$/,
        )
      }
    })

    it("throws naming the read whose offset, cover or mismatch is no base's", () => {
      expect(withRead('firstNodeOffset', Number.NaN)).toThrow(
        'Track r1 states firstNodeOffset NaN, where it takes a number of 0 or more',
      )
      expect(withRead('finalNodeCoverLength', -4)).toThrow(
        'Track r1 states finalNodeCoverLength -4, where it takes a number of 0 or more',
      )
      expect(withMismatch('pos', '2')).toThrow(
        'Track r1 states a mismatch on node 1 at pos "2", where it takes a number of 0 or more',
      )
      expect(withMismatch('pos', undefined)).toThrow(
        'Track r1 states a mismatch on node 1 at pos undefined, where it takes a number of 0 or more',
      )
      expect(withMismatch('length', Number.NaN)).toThrow(
        'Track r1 states a mismatch on node 1 of length NaN, where it takes a number of 0 or more',
      )
    })

    it('throws where two nodes share a name', () => {
      expect(() => layoutTubeMap([...nodes, { name: '2' }], tracks)).toThrow(
        'Two nodes are named 2, where every node takes a name of its own',
      )
    })

    it('throws where two tracks or reads share an id, whichever lists they are in', () => {
      const [ref, alt] = [tracks[0]!, tracks[1]!]
      expect(() => layoutTubeMap(nodes, [ref, { ...alt, id: 0 }])).toThrow(
        'Two tracks or reads state id 0, ref and alt, where each takes an id of its own',
      )
      expect(() => layoutTubeMap(nodes, tracks, [{ ...read, id: 1 }])).toThrow(
        'Two tracks or reads state id 1, alt and r1, where each takes an id of its own',
      )
      const unnamed = { id: 7, sequence: ['1'], sourceTrackID: 1 }
      expect(() =>
        layoutTubeMap(nodes, tracks, [unnamed, { ...unnamed }]),
      ).toThrow(
        'Two tracks or reads state id 7, where each takes an id of its own',
      )
    })

    it('takes a count of 0 or a fraction, a node of no bases and a read that states neither offset', () => {
      expect(withTrack('count', 0)).not.toThrow()
      expect(withTrack('count', 0.2)).not.toThrow()
      expect(withNode(0)).not.toThrow()
      expect(withRead('mapping_quality', Number.NaN)).not.toThrow()
      expectFiniteGeometry(layoutTubeMap(nodes, tracks, [read])!)
    })
  })

  // a walk standing for n identical haplotypes is n tubes wide, so two
  // bundles' widths compare as their counts
  it('widens a tube by its count linearly when asked', () => {
    const bundled = layoutTubeMap(
      nodes,
      [
        { ...tracks[0]!, count: 1 },
        { ...tracks[1]!, count: 6 },
      ],
      [],
      {
        transform: MERGE,
        tubes: {
          encoding: {
            strokeWidth: {
              field: 'count',
              scale: { type: 'linear', domain: [0, 1], range: [0, 4] },
            },
          },
        },
      },
    )!
    const width = (id: number) => bundled.tracks.find(t => t.id === id)?.width
    expect([width(tracks[0]!.id), width(tracks[1]!.id)]).toEqual([4, 24])
    expectFiniteGeometry(bundled)
  })

  it('leaves a node no track reaches unsized when placing reads', () => {
    const layout = layoutTubeMap(
      [...nodes, { name: 'apart', seq: 'TTTT' }],
      tracks,
      [{ id: 2, type: 'read', sequence: ['1', '3'], sourceTrackID: 1 }],
    )!
    // filter, not find: find visits the hole at index 0
    const [apart] = layout.nodes.filter(n => n.name === 'apart')
    expect(apart).toBeDefined()
    expect(apart!.order).toBe(-1)
    expect(apart!.contentHeight).toBeUndefined()
  })

  it('stacks the nodes of one column that no haplotype visits', () => {
    const bubble: InputNode[] = ['1', 'A', 'B', '2'].map(name => ({
      name,
      seq: 'ACGTAC',
    }))
    const reference: InputTrack[] = [
      { id: 0, name: 'ref', sequence: ['1', '2'], sourceTrackID: 0 },
    ]
    const reads: InputTrack[] = [
      ['1', 'A', '2'],
      ['1', 'B', '2'],
      ['1', 'B', '2'],
    ].map((sequence, i) => ({
      id: 10 + i,
      type: 'read',
      sequence,
      sourceTrackID: 1,
      firstNodeOffset: 1,
      finalNodeCoverLength: 3,
    }))
    const stacked = (layout: TubeMapLayout) => {
      const [a] = layout.nodes.filter(n => n.name === 'A')
      const [b] = layout.nodes.filter(n => n.name === 'B')
      expect(a!.order).toBe(b!.order)
      const [upper, lower] = a!.y < b!.y ? [a!, b!] : [b!, a!]
      expect(lower.y).toBeGreaterThan(upper.y + upper.contentHeight)
    }
    const topology = layoutTopology(bubble, reference, reads)!
    stacked(placeTubeMap(topology))
    stacked(placeTubeMap(topology, mappedAtLeast(60)))
    const alleles: InputTrack[] = [
      ...reference,
      { id: 1, name: 'a', sequence: ['1', 'A', '2'], sourceTrackID: 0 },
      { id: 2, name: 'b', sequence: ['1', 'B', '2'], sourceTrackID: 0 },
    ]
    stacked(layoutTubeMap(bubble, alleles, [], { tubes: { stat: 'band' } })!)
  })

  describe('reads sharing a row of a node', () => {
    const chain: InputNode[] = [
      { name: '1', seq: 'ACGTACGTAC' },
      { name: '2', seq: 'ACGTACGTACGTACGTACGT' },
      { name: '3', seq: 'ACGTACGTAC' },
    ]
    const reference: InputTrack[] = [
      { id: 0, name: 'ref', sequence: ['1', '2', '3'], sourceTrackID: 0 },
    ]
    const read = (
      id: number,
      sequence: string[],
      firstNodeOffset: number,
      finalNodeCoverLength: number,
    ): InputTrack => ({
      id,
      type: 'read',
      sequence,
      sourceTrackID: 1,
      firstNodeOffset,
      finalNodeCoverLength,
    })
    // each read's y on the 20 bp node 2
    const rows = (reads: InputTrack[]) => {
      const layout = layoutTubeMap(chain, reference, reads)!
      const two = layout.nodeMap.get('2')
      return layout.reads
        .toSorted((a, b) => a.id - b.id)
        .map(r => r.path.find(segment => segment.node === two)!.y)
    }

    it('shares one between a read ending on the left and one starting clear of it', () => {
      const [ends, starts] = rows([
        read(10, ['1', '2'], 2, 4),
        read(11, ['2', '3'], 10, 5),
      ])
      expect(starts).toBe(ends)
    })

    it('wants a base between a read that ends and the one that starts after it', () => {
      const touching = rows([
        read(10, ['1', '2'], 2, 4),
        read(11, ['2', '3'], 4, 5),
      ])
      expect(new Set(touching).size).toBe(2)
      const apart = rows([
        read(10, ['1', '2'], 2, 4),
        read(11, ['2', '3'], 5, 5),
      ])
      expect(new Set(apart).size).toBe(1)
    })

    it('keeps a read that ends on a reverse visit off the row of one starting under it', () => {
      // bases 16 to 19 of node 2, which the read enters from its right end
      const [ends, starts] = rows([
        read(10, ['1', '-2'], 2, 4),
        read(11, ['2', '3'], 10, 5),
      ])
      expect(starts).not.toBe(ends)
    })

    it('keeps a read that starts on a reverse visit off the row of one ending under it', () => {
      // bases 0 to 9 of node 2, which the read leaves by its left end
      const [ends, starts] = rows([
        read(10, ['1', '2'], 2, 4),
        read(11, ['-2', '3'], 10, 5),
      ])
      expect(starts).not.toBe(ends)
    })

    it('shares one between reverse visits that cover opposite ends', () => {
      const [ends, starts] = rows([
        read(10, ['1', '-2'], 2, 4),
        read(11, ['-2', '3'], 10, 5),
      ])
      expect(starts).toBe(ends)
    })

    it('keeps a read inside the node two bases right and three bases left of its neighbours', () => {
      const beside = (inside: InputTrack) =>
        new Set(
          rows([
            read(10, ['1', '2'], 2, 4),
            read(11, ['2', '3'], 14, 5),
            inside,
          ]),
        ).size
      expect(beside(read(12, ['2'], 6, 11))).toBe(1)
      expect(beside(read(12, ['2'], 5, 11))).toBe(2)
      expect(beside(read(12, ['2'], 6, 12))).toBe(2)
    })

    it('makes a node as tall as the reads inside it reach', () => {
      const layout = layoutTubeMap(chain, reference, [
        read(10, ['2'], 2, 12),
        read(11, ['2'], 4, 14),
      ])!
      const two = layout.nodes[layout.nodeMap.get('2')!]!
      expect(two.y + two.contentHeight).toBe(
        maxOf(layout.reads.map(r => r.path[0]!.y! + r.width)),
      )
    })

    it('draws a read that aligns no base where it stands', () => {
      const layout = layoutTubeMap(chain, reference, [read(10, ['2'], 6, 6)])!
      expect(layout.shapes.rectangles.filter(r => r.id === 10)).toHaveLength(1)
    })

    it('refuses a read whose id names a band', () => {
      expect(() =>
        layoutTubeMap(chain, reference, [read(1_000_000_010, ['2'], 2, 12)]),
      ).toThrow(
        'Track 1000000010 states id 1000000010, where ids from 1,000,000,000 up name bands',
      )
    })

    // Three reads that turn back at node 2's right end, the middle one ending
    // in the 4 px past that edge
    it('stacks the turns at a node 10 px apart, however far past the edge a read ends', () => {
      const layout = layoutTubeMap(
        chain,
        reference,
        [5, 0, 5].map((cover, i) => read(10 + i, ['2', '-2'], 2 + i, cover)),
        { nodes: { encoding: { width: { value: 84 } } } },
      )!
      const two = layout.nodes[layout.nodeMap.get('2')!]!
      const ends = layout.shapes.rectangles
        .filter(r => r.id === 11)
        .map(r => r.xEnd)
      expect(maxOf(ends)).toBeGreaterThan(two.x + two.pixelWidth)
      const outer = layout.shapes.turns
        .map(turn => turn.xEnd)
        .toSorted((a, b) => a - b)
      expect(outer).toHaveLength(3)
      expect(outer.slice(1).map((x, i) => x - outer[i]!)).toEqual([10, 10])
    })
  })

  it('turns a node the reference walks backwards around, reads and all', () => {
    const line: InputNode[] = [
      { name: '1', seq: 'AAAA' },
      { name: '2', seq: 'ACGG' },
      { name: '3', seq: 'TTTT' },
    ]
    const layout = layoutTubeMap(
      line,
      [{ id: 0, sequence: ['1', '-2', '3'], sourceTrackID: 0 }],
      [
        {
          id: 1,
          type: 'read',
          sequence: ['1', '-2', '3'],
          sourceTrackID: 1,
          sequenceNew: [
            { nodeName: '1', mismatches: [] },
            {
              nodeName: '-2',
              mismatches: [{ type: 'substitution', pos: 1, seq: 'A' }],
            },
            { nodeName: '3', mismatches: [] },
          ],
        },
      ],
    )!
    const [two] = layout.nodes.filter(n => n.name === '2')
    expect(two!.seq).toBe('CCGT')
    const [read] = layout.reads
    expect(read!.sequence).toEqual(['1', '2', '3'])
    expect(read!.path.every(s => s.isForward)).toBe(true)
    expect(layout.shapes.turns).toEqual([])
    expect(two!.seq[read!.sequenceNew![1]!.mismatches[0]!.pos]).toBe('C')
  })

  describe('merging nodes under a read that crosses an inversion', () => {
    // A merges B; the reads walk the merged run backwards
    const line: InputNode[] = [
      { name: 'X', seq: 'CC' },
      { name: 'A', seq: 'AC' },
      { name: 'B', seq: 'GT' },
    ]
    const ref: InputTrack = {
      id: 0,
      sequence: ['X', 'A', 'B'],
      sourceTrackID: 0,
    }
    const layoutRead = (read: Partial<InputTrack>) =>
      layoutTubeMap(
        line,
        [ref],
        [{ id: 1, type: 'read', sourceTrackID: 1, sequence: [], ...read }],
        { transform: MERGE },
      )!.reads[0]!

    it('folds a reverse visit into the visit after it', () => {
      const read = layoutRead({
        sequence: ['-B', '-A', 'X'],
        firstNodeOffset: 1,
        finalNodeCoverLength: 1,
        sequenceNew: [
          {
            nodeName: '-B',
            mismatches: [{ type: 'substitution', pos: 0, seq: 'G' }],
          },
          {
            nodeName: '-A',
            mismatches: [{ type: 'substitution', pos: 1, seq: 'G' }],
          },
          { nodeName: 'X', mismatches: [] },
        ],
      })
      expect(read.sequence).toEqual(['-A', 'X'])
      expect(read.firstNodeOffset).toBe(1)
      expect(read.sequenceNew![0]!.mismatches.map(m => m.pos)).toEqual([0, 3])
    })

    it('counts a reverse visit from the merged node’s right end', () => {
      const read = layoutRead({
        sequence: ['X', '-B', '-A'],
        firstNodeOffset: 1,
        finalNodeCoverLength: 2,
        sequenceNew: [
          { nodeName: 'X', mismatches: [] },
          {
            nodeName: '-B',
            mismatches: [{ type: 'substitution', pos: 1, seq: 'G' }],
          },
          { nodeName: '-A', mismatches: [] },
        ],
      })
      expect(read.sequence).toEqual(['X', '-A'])
      expect(read.sequenceNew!.map(e => e.mismatches.map(m => m.pos))).toEqual([
        [],
        [1],
      ])
      expect(read.finalNodeCoverLength).toBe(4)
    })
  })

  it('reverse-complements a turned node in its own case, IUPAC codes and all', () => {
    const layout = layoutTubeMap(
      [
        { name: '1', seq: 'ACGT' },
        { name: '2', seq: 'aaccg' },
        { name: '3', seq: 'GGRT' },
        { name: '4', seq: 'A*' },
      ],
      [{ id: 0, sequence: ['1', '-2', '-3', '-4'], sourceTrackID: 0 }],
    )!
    expect(layout.nodes.flatMap(node => [node.seq])).toEqual([
      'ACGT',
      'cggtt',
      'AYCC',
      'NT',
    ])
  })

  // GRCh38 and 90 haplotypes through MICB to KIR3DL1, and two copies of each
  // distinct forward walk that step back over three to twelve of its nodes,
  // across tall stacks of lanes
  it('gives a lane change right to left the room one left to right gets', () => {
    const fixture = readGraph('micb-kir3dl1.json')
    const { nodes } = fixture
    const distinct = new Map(
      fixture.tracks
        .slice(1)
        .filter(track => !track.sequence[0]!.startsWith('-'))
        .map(track => [track.sequence.join(' '), track]),
    )
    const tracks = [
      ...fixture.tracks,
      ...[0, 1].flatMap(set =>
        [...distinct.values()].map((track, i) => ({
          ...track,
          id: 900 + 100 * set + i,
          name: `copy${set}.${i}`,
          sequence: [
            ...track.sequence.slice(0, 9 + ((i + 3 * set) % 7)),
            ...track.sequence.slice(3 + (i % 4)),
          ],
        })),
      ),
    ]
    const layout = layoutTubeMap(nodes, tracks)!
    const left: number[] = []
    const right: number[] = []
    layout.nodes.forEach(({ order, x, pixelWidth }) => {
      if (order >= 0) {
        left[order] = x
        right[order] = Math.max(right[order] ?? -Infinity, x + pixelWidth)
      }
    })
    const room = (rise: number) =>
      COLUMN_GAP + (rise <= 35 ? rise / 1.75 : 20 * Math.sqrt(rise / 35))
    const steps = layout.tracks.flatMap(track =>
      track.path.slice(1).flatMap((to, i) => {
        const from = track.path[i]!
        const gap = Math.max(from.order, to.order)
        return Math.abs(to.order - from.order) === 1 && to.y !== from.y
          ? [
              {
                backward: to.order < from.order,
                cramped:
                  left[gap]! - right[gap - 1]! + 1e-6 <
                  room(Math.abs(to.y! - from.y!)),
              },
            ]
          : []
      }),
    )
    expect(steps.filter(step => step.backward).length).toBeGreaterThan(5)
    expect(steps.filter(step => step.cramped)).toEqual([])
  })

  // Ten of the haplotypes through MICB to KIR3DL1 are stored back to front,
  // each the same walk as others stored forward
  it('draws a haplotype stored back to front as the same walk stored forward, and marks it reverse', () => {
    const { nodes, tracks } = readGraph('micb-kir3dl1.json')
    const forward = tracks.map(track =>
      track.sequence[0]!.startsWith('-')
        ? {
            ...track,
            sequence: track.sequence.map(flip).toReversed(),
            isCompletelyReverse: track.isCompletelyReverse !== true,
          }
        : track,
    )
    expect(forward).not.toEqual(tracks)
    expect(layoutTubeMap(nodes, tracks)).toEqual(layoutTubeMap(nodes, forward))
  })

  describe('turning a haplotype stored back to front', () => {
    const line = (names: string[]): InputNode[] =>
      names.map(name => ({ name, seq: 'ACGTACGT' }))
    const walk = (id: number, sequence: string[], start?: number) => ({
      id,
      name: `w${id}`,
      sequence,
      sourceTrackID: 0,
      ...(start === undefined ? {} : { indexOfFirstBase: start }),
    })
    const turnedOver = (layout: TubeMapLayout) =>
      layout.tracks.filter(t => t.isCompletelyReverse === true).map(t => t.id)

    it('turns a ruler stored back to front like any haplotype, and marks it reverse', () => {
      const tracks = [
        walk(0, ['1', '2', '3', '4']),
        walk(1, ['-4', '-2', '-1'], 100),
        walk(2, ['1', '3', '4']),
      ]
      const layout = layoutTubeMap(line(['1', '2', '3', '4']), tracks)!
      const ruler = layout.tracks.find(t => t.id === 1)!
      expect(ruler.sequence.map(forward)).toEqual(['1', '2', '4'])
      expect(turnedOver(layout)).toEqual([1])
      const banded = layoutTubeMap(line(['1', '2', '3', '4']), tracks, [], {
        tubes: { stat: 'band' },
      })!
      expect(banded.banded.tubes?.reverse).toBe(false)
    })

    it('settles a walk off the reference by the haplotypes that share its nodes', () => {
      const layout = layoutTubeMap(
        line(['1', '3', '10', '11']),
        [
          walk(0, ['1', '3']),
          walk(1, ['1', '11', '10', '3']),
          walk(2, ['1', '11', '10', '3']),
          walk(3, ['11', '10']),
        ],
        [],
        { tubes: { stat: 'band' } },
      )!
      expect(turnedOver(layout)).toEqual([])
      expect(layout.banded.tubes?.reverse).toBe(false)
      expect(
        [...layout.bandMeta.values()]
          .map(m => m.label)
          .filter(l => l.includes('Node 11 → Node 10')),
      ).toEqual(['3 haplotypes (100%): Node 11 → Node 10'])
    })

    it('settles walks that share nodes only with each other alike', () => {
      const layout = layoutTubeMap(line(['1', '2', '21', '22', '30']), [
        walk(0, ['1', '2']),
        walk(1, ['22', '21']),
        walk(2, ['22', '21', '30']),
      ])!
      expect(
        layout.tracks
          .filter(t => t.id > 0)
          .toSorted((a, b) => a.id - b.id)
          .map(t => t.sequence.map(forward).join(' ')),
      ).toEqual(['22 21', '22 21 30'])
    })

    it('settles a walk off the reference by the strand most haplotypes walk', () => {
      const nodes = line(['1', '2', '3', '10'])
      const contig = (haplotypes: InputTrack[]) =>
        turnedOver(
          layoutTubeMap(nodes, [
            walk(0, ['1', '2', '3']),
            ...haplotypes,
            walk(3, ['10']),
          ])!,
        ).includes(3)
      const many = { ...walk(1, ['1', '10', '3']), count: 50 }
      const one = walk(2, ['1', '-10', '3'])
      expect(contig([one, many])).toBe(false)
      expect(contig([many, one])).toBe(false)
    })

    it('measures progress between nodes the reference visits once', () => {
      const layout = layoutTubeMap(line(['X', 'A', 'B', 'C', 'D']), [
        walk(0, ['X', 'A', 'B', 'C', 'D', 'X']),
        walk(1, ['A', '-D', '-C', '-B', 'X']),
      ])!
      expect(turnedOver(layout)).toEqual([])
    })

    it('orients a walk in a band panel as in the whole view', () => {
      const named = (name: string, sequence: string[]) => ({
        id: ['REF', 'A', 'B'].indexOf(name),
        name: `${name}#0#chr1`,
        sequence,
        sourceTrackID: 0,
      })
      const spec: TubeMapSpec = { tubes: { stat: 'band' } }
      const topology = layoutTopology(
        line(['1', '2', '3', '11', '12']),
        [
          named('REF', ['1', '2', '3']),
          named('A', ['1', '12', '11', '3']),
          named('B', ['12', '11']),
        ],
        [],
        spec,
      )!
      const { panels } = placeFacets(topology, {
        ...spec,
        facet: { field: 'sample' },
      })
      expect(panels.map(p => p.layout.banded.tubes?.reverse ?? false)).toEqual(
        panels.map(() => false),
      )
    })

    it('follows a reference that visits a node twice along the copy the walk is on', () => {
      const layout = layoutTubeMap(line(['1', '2', '3', '4', '5']), [
        walk(0, ['1', '5', '2', '4', '5', '3']),
        walk(1, ['2', '-4', '5']),
      ])!
      const hap = layout.tracks.find(t => t.id === 1)!
      expect(hap.sequence.map(forward)).toEqual(['2', '4', '5'])
      expect(turnedOver(layout)).toEqual([])
    })
  })

  it('draws a gap between a haplotype that ends and one that starts across it', () => {
    const layout = layoutTubeMap(
      nodes,
      [['1', '2'], ['1'], ['2']].map((sequence, id) => ({
        id,
        sequence,
        sourceTrackID: 0,
      })),
    )!
    const drawn = (id: number) =>
      layout.shapes.rectangles.filter(r => r.id === id)
    const end = maxOf(drawn(1).map(r => r.xEnd))
    const start = minOf(drawn(2).map(r => r.xStart))
    expect(start - end).toBeGreaterThan(2)
  })

  it('leaves out a haplotype that steps on no node', () => {
    const none: InputTrack = {
      id: 2,
      name: 'none',
      sequence: [],
      sourceTrackID: 0,
    }
    const drawn = layoutTubeMap(nodes, tracks)
    expect(layoutTubeMap(nodes, [...tracks, none])).toEqual(drawn)
    expect(layoutTubeMap(nodes, [none, ...tracks])).toEqual(drawn)
    expect(layoutTubeMap(nodes, [none])).toBeUndefined()
  })

  it('draws a rare haplotype as narrow in its sample’s panel as beside a common one', () => {
    const counted: InputTrack[] = [
      { name: 'GRCh38#0#chr1', count: 1, sequence: ['1', '2', '4'] },
      { name: 'HG002#1#chr1', count: 1, sequence: ['1', '3', '4'] },
      { name: 'HG003#1#chr1', count: 20, sequence: ['1', '4'] },
    ].map((track, id) => ({ ...track, id, sourceTrackID: 0 }))
    const topology = layoutTopology(nodes, counted)!
    const widths = (layout: TubeMapLayout) =>
      Object.fromEntries(layout.tracks.map(t => [t.name, t.width]))
    const whole = widths(placeTubeMap(topology))
    const { panels } = placeFacets(topology, { facet: { field: 'sample' } })
    expect(panels.map(panel => panel.facet)).toEqual([
      { field: 'sample', key: 'HG002' },
      { field: 'sample', key: 'HG003' },
    ])
    for (const { layout } of panels) {
      expect(whole).toMatchObject(widths(layout))
    }
  })

  it('splits unnamed haplotypes from the reference when no track carries a ruler', () => {
    const unnamed: InputTrack[] = [
      ['1', '2', '4'],
      ['1', '3', '4'],
      ['1', '4'],
    ].map((sequence, id) => ({ id, sequence, sourceTrackID: 0 }))
    const { panels } = placeFacets(layoutTopology(nodes, unnamed)!, {
      facet: { field: 'sample' },
    })
    expect(panels).toHaveLength(1)
    expect(panels[0]).toMatchObject({
      facet: { field: 'sample', key: null },
      haplotypeCount: 2,
    })
  })

  it('returns undefined when every track is hidden', () => {
    const hidden = tracks.map(t => ({ ...t, hidden: true }))
    expect(
      layoutTubeMap(nodes, hidden, [], { transform: MERGE }),
    ).toBeUndefined()
  })

  it('gives every curve and node a path', () => {
    const layout = layoutTubeMap(nodes, tracks)!
    const curves = curvePaths(layout.shapes.curves, 'haplotype')
    expect(curves.length).toBeGreaterThan(0)
    for (const curve of curves) {
      expect(curve.path).toMatch(/^M [\d.-]+ [\d.-]+ C /)
    }
    // forEach, not for...of: it skips the hole at index 0
    layout.nodes.forEach(node => {
      expect(nodeOutlinePath(node)).not.toContain('NaN')
    })
  })

  it('puts each base under its letter, and a read ending on a 1 bp node inside it', () => {
    const charWidth = 8.401
    const long: InputNode = { name: '5', seq: 'ACGT'.repeat(25) }
    const layout = layoutTubeMap(
      [...nodes, long],
      [{ ...tracks[0]!, sequence: ['1', '2', '4', '5'] }, tracks[1]!],
      [
        {
          id: 2,
          type: 'read',
          sequence: ['1', '2'],
          sourceTrackID: 1,
          firstNodeOffset: 0,
          finalNodeCoverLength: 1,
        },
      ],
      { nodes: { encoding: { width: { scale: { type: 'identity' } } } } },
      { charWidth },
    )!
    layout.nodes.forEach(node => {
      // the label draws letter i from node.x - 4 + i * charWidth
      for (let base = 0; base <= node.sequenceLength; base += 1) {
        const x = getXCoordinateOfBaseWithinNode(node, base)!
        expect(Math.abs(x - (node.x - 4 + base * charWidth))).toBeLessThan(1)
      }
    })
    const [one, snp] = layout.nodes.filter(
      n => n.name === '1' || n.name === '2',
    )
    const read = layout.shapes.rectangles.filter(r => r.type === 'read')
    expect(minOf(read.map(r => r.xStart))).toBeGreaterThan(one!.x - 9)
    expect(maxOf(read.map(r => r.xEnd))).toBeLessThan(snp!.x + 9)
  })

  // the x of each edge's control points, top edge first
  const controlsOf = (path: string) =>
    [...path.matchAll(/C ([\d.-]+) /g)].map(m => Number(m[1]))

  it('fans out only the curves that share both ends', () => {
    // six tracks leaving a gap for another gap, each in its own order slot
    const gapToGap = (order: number): TrackCurve => ({
      xStart: order * 100,
      yStart: 0,
      xEnd: order * 100 + 40,
      yEnd: 20,
      width: 4,
      id: order,
      type: 'haplotype',
      nodeStart: null,
      nodeEnd: null,
      orderStart: order,
      orderEnd: order + 1,
    })
    const curves = curvePaths([5, 4, 3, 2, 1, 0].map(gapToGap), 'haplotype')
    expect(curves.map(c => c.orderStart)).toEqual([0, 1, 2, 3, 4, 5])
    const shapes = new Set(
      curves.map(({ xStart, path }) =>
        controlsOf(path!)
          .map(x => (x - xStart).toFixed(6))
          .join(),
      ),
    )
    expect(shapes.size).toBe(1)
  })

  it('a steep wide curve turns its outer edge late and its inner edge early', () => {
    const steep = (width: number, yEnd: number): TrackCurve => ({
      xStart: 0,
      yStart: 0,
      xEnd: 20,
      yEnd,
      width,
      id: 0,
      type: 'haplotype',
      nodeStart: 1,
      nodeEnd: 2,
      orderStart: 0,
      orderEnd: 1,
    })
    const [falling] = curvePaths([steep(10, 200)], 'haplotype')
    const [top, bottom] = controlsOf(falling!.path!)
    expect(top! - bottom!).toBeGreaterThan(8)
    const [rising] = curvePaths([steep(10, -200)], 'haplotype')
    const [riseTop, riseBottom] = controlsOf(rising!.path!)
    expect(riseBottom! - riseTop!).toBeGreaterThan(8)
    const [shallow] = curvePaths([steep(10, 2)], 'haplotype')
    const [flatTop, flatBottom] = controlsOf(shallow!.path!)
    expect(Math.abs(flatTop! - flatBottom!)).toBeLessThan(2)
  })

  const steepPair = (yEnd: number): TrackCurve[] =>
    [
      { width: 4, reference: true },
      { width: 60, reference: false },
    ].map(({ width, reference }, id) => ({
      xStart: 0,
      yStart: id * 4,
      xEnd: 400,
      yEnd: yEnd + id * 4,
      width,
      id,
      type: 'haplotype',
      nodeStart: 1,
      nodeEnd: 2,
      orderStart: 0,
      orderEnd: 1,
      ...(reference ? { reference } : {}),
    }))
  const spreadOf = (c: TrackCurve) => {
    const [top, bottom] = controlsOf(c.path!)
    return Math.abs(top! - bottom!) / Math.abs(c.xEnd - c.xStart)
  }

  it('judges steepness at the width a squeezed gap draws at', () => {
    const [, wide] = curvePaths(steepPair(200), 'haplotype')
    const [, squeezed] = curvePaths(steepPair(200), 'haplotype', {
      gapWidth: 24,
    })
    expect(spreadOf(squeezed!)).toBeGreaterThan(2 * spreadOf(wide!))
  })

  it('a steep gap gives the reference its spread before a wide tube beside it', () => {
    const [reference, wide] = curvePaths(steepPair(200), 'haplotype', {
      gapWidth: 24,
    })
    // a 4 px tube through a 24 px gap, steep enough to want all of its 4 px
    expect(spreadOf(reference!) * 0.75 * 24).toBeCloseTo(4, 0)
    expect(spreadOf(reference!) + spreadOf(wide!)).toBeCloseTo(0.8)
  })

  it('tubes changing lanes together share each edge between neighbours', () => {
    const stacked = [0, 10, 20].map((y, id): TrackCurve => ({
      xStart: 0,
      yStart: y,
      xEnd: 20,
      yEnd: y + 200,
      width: 10,
      id,
      type: 'haplotype',
      nodeStart: 1,
      nodeEnd: 2,
      orderStart: 0,
      orderEnd: 1,
    }))
    const curves = curvePaths(stacked, 'haplotype')
    for (let i = 1; i < curves.length; i++) {
      expect(controlsOf(curves[i]!.path!)[0]).toBeCloseTo(
        controlsOf(curves[i - 1]!.path!)[1]!,
      )
    }
  })

  describe('coarsened haplotype bands', () => {
    const bandLabels = (
      alts: InputTrack[],
      transform: TubeMapSpec['transform'] = [],
    ) => {
      const layout = layoutTubeMap(nodes, [tracks[0]!, ...alts], [], {
        transform,
        tubes: { stat: 'band' },
      })!
      return {
        labels: [...layout.bandMeta.values()].map(meta => meta.label).sort(),
        coarsened: layout.banded.tubes,
      }
    }

    // node 2 is left by its right end by a wide band and a thin one, and entered
    // there by the band of a walk that turns
    it('keeps bands of unlike widths off each other where they meet a node', () => {
      const alt = (id: number, count: number, sequence: string[]) => ({
        id,
        name: `h${id}`,
        count,
        sequence,
        sourceTrackID: 0,
      })
      const layout = layoutTubeMap(
        nodes,
        [
          alt(0, 1, ['1', '2', '3', '4']),
          alt(1, 90, ['1', '2', '3', '4']),
          alt(2, 9, ['1', '2', '4']),
          alt(3, 30, ['1', '3', '-2', '4']),
          alt(4, 4, ['1', '-2', '3']),
        ],
        [],
        { tubes: { stat: 'band' } },
      )!
      const two = layout.nodeMap.get('2')
      const rightEnd = layout.reads
        .flatMap(({ path, width }) => [
          { segment: path[0]!, forward: true, width },
          { segment: path.at(-1)!, forward: false, width },
        ])
        .filter(
          ({ segment, forward }) =>
            segment.node === two && segment.isForward === forward,
        )
        .toSorted((a, b) => a.segment.y! - b.segment.y!)
      expect(rightEnd.length).toBeGreaterThan(2)
      for (const [i, { segment }] of rightEnd.slice(1).entries()) {
        const above = rightEnd[i]!
        expect(segment.y!).toBeGreaterThanOrEqual(
          above.segment.y! + above.width - 1e-6,
        )
      }
    })

    it('counts a haplotype once on an edge it loops back over, and sizes the band by its crossings', () => {
      const looping: InputTrack = {
        id: 1,
        name: 'loop',
        sequence: ['1', '2', '4', '2', '4', '2', '4'],
        sourceTrackID: 0,
      }
      const { labels, coarsened } = bandLabels([looping])
      expect(labels).toContain(
        '1 haplotype (100%), 3 crossings: Node 2 → Node 4',
      )
      expect(coarsened).toEqual({ unit: 'haplotype', total: 1, reverse: false })
    })

    it('counts a haplotype once on an edge it crosses both ways unstranded', () => {
      const turnaround: InputTrack = {
        id: 1,
        name: 'turn',
        sequence: ['1', '2', '-2', '-1'],
        sourceTrackID: 0,
      }
      const other: InputTrack = {
        id: 2,
        name: 'other',
        sequence: ['1', '3', '4'],
        sourceTrackID: 0,
      }
      const { labels } = bandLabels([turnaround, other], [{ type: 'unstrand' }])
      expect(labels.filter(l => l.endsWith('Node 1 → Node 2'))).toEqual([
        '1 haplotype (50%), 2 crossings: Node 1 → Node 2',
      ])
    })

    it('turns a haplotype stored back to front around to join its allele', () => {
      const { labels, coarsened } = bandLabels([
        { id: 1, sequence: ['-4', '-3', '-1'], sourceTrackID: 0 },
        { id: 2, sequence: ['1', '3', '4'], sourceTrackID: 0 },
      ])
      expect(labels).toEqual([
        '2 haplotypes (100%): Node 1 → Node 3',
        '2 haplotypes (100%): Node 3 → Node 4',
      ])
      expect(coarsened?.reverse).toBe(false)
    })

    it('keeps a band reverse where a haplotype runs through an inversion', () => {
      const line: InputNode[] = ['1', '2', '3', '4'].map(name => ({
        name,
        seq: 'ACGT',
      }))
      const layout = layoutTubeMap(
        line,
        [
          {
            id: 0,
            name: 'ref',
            sequence: ['1', '2', '3', '4'],
            sourceTrackID: 0,
          },
          { id: 1, sequence: ['1', '-3', '-2', '4'], sourceTrackID: 0 },
        ],
        [],
        { tubes: { stat: 'band' } },
      )!
      expect([...layout.bandMeta.values()].map(m => m.label)).toContain(
        '1 haplotype (100%): Node -3 → Node -2',
      )
      expect(layout.banded.tubes?.reverse).toBe(true)
    })

    describe('a haplotype with most of its nodes inside an inversion', () => {
      const line: InputNode[] = [
        { name: 'A', seq: 'ACGT' },
        { name: 'B', seq: 'ACGTACGTACGTACGT' },
        { name: 'C', seq: 'ACGTACGTACGTACGT' },
        { name: 'D', seq: 'ACGTACGTACGTACGT' },
        { name: 'E', seq: 'ACGT' },
      ]
      const banded = (walks: string[][]) =>
        layoutTubeMap(
          line,
          [['A', 'B', 'C', 'D', 'E'], ...walks].map((sequence, id) => ({
            id,
            sequence,
            sourceTrackID: 0,
          })),
          [],
          {
            tubes: { stat: 'band' },
          },
        )!
      const labelsOf = (layout: TubeMapLayout) =>
        [...layout.bandMeta.values()].map(meta => meta.label).sort()
      const inverted = ['A', '-D', '-C', '-B', 'E']

      it('keeps the flanks forward and the block reversed', () => {
        expect(labelsOf(banded([inverted, inverted, inverted]))).toEqual([
          '3 haplotypes (100%): Node -B → Node E',
          '3 haplotypes (100%): Node -C → Node -B',
          '3 haplotypes (100%): Node -D → Node -C',
          '3 haplotypes (100%): Node A → Node -D',
        ])
      })

      it('turns the same haplotype around when it is stored back to front', () => {
        expect(
          labelsOf(banded([inverted, ['-E', 'B', 'C', 'D', '-A']])),
        ).toEqual(labelsOf(banded([inverted, inverted])))
      })

      it('keeps a walk that the window cuts inside the block', () => {
        expect(
          labelsOf(
            banded([
              ['A', '-D', '-C'],
              ['-C', '-B', 'E'],
            ]),
          ),
        ).toEqual([
          '1 haplotype (50%): Node -B → Node E',
          '1 haplotype (50%): Node -C → Node -B',
          '1 haplotype (50%): Node -D → Node -C',
          '1 haplotype (50%): Node A → Node -D',
        ])
      })

      it('turns around a walk that lies wholly inside the block, which reads as stored back to front', () => {
        expect(labelsOf(banded([['-D', '-C', '-B']]))).toEqual([
          '1 haplotype (100%): Node B → Node C',
          '1 haplotype (100%): Node C → Node D',
        ])
      })

      it('marks the run through the block reverse, and no other', () => {
        const layout = layoutTubeMap(
          line,
          [
            { id: 0, sequence: ['A', 'B', 'C', 'D', 'E'], sourceTrackID: 0 },
            { id: 1, sequence: inverted, sourceTrackID: 0 },
          ],
          [],
        )!
        const runs = layout.shapes.rectangles.filter(r => r.id === 1)
        const block = layout.nodes[layout.nodeMap.get('C')!]!
        expect(runs.filter(r => r.reverse)).toHaveLength(1)
        expect(
          runs
            .filter(r => r.reverse)
            .every(
              r => r.xStart <= block.x && r.xEnd >= block.x + block.pixelWidth,
            ),
        ).toBe(true)
        expect(
          layout.shapes.rectangles.filter(r => r.id === 0 && r.reverse),
        ).toEqual([])
      })

      it('keeps a forward walk that steps back past its start, as a tandem copy does', () => {
        expect(labelsOf(banded([['C', 'D', 'A', 'B']]))).toEqual([
          '1 haplotype (100%): Node A → Node B',
          '1 haplotype (100%): Node C → Node D',
          '1 haplotype (100%): Node D → Node A',
        ])
      })

      it('goes by orientation when a walk ends on the reference node it started on', () => {
        expect(labelsOf(banded([['-C', '-B', '-C']]))).toEqual([
          '1 haplotype (100%): Node B → Node C',
          '1 haplotype (100%): Node C → Node B',
        ])
      })
    })

    it('never rounds a share to 0% or 100% that is neither', () => {
      const { labels } = bandLabels([
        { id: 1, sequence: ['1', '2', '4'], sourceTrackID: 0, count: 199 },
        { id: 2, sequence: ['1', '3', '4'], sourceTrackID: 0 },
      ])
      expect(labels).toEqual([
        '1 haplotype (<1%): Node 1 → Node 3',
        '1 haplotype (<1%): Node 3 → Node 4',
        '199 haplotypes (>99%): Node 1 → Node 2',
        '199 haplotypes (>99%): Node 2 → Node 4',
      ])
    })
  })

  describe('topology and placement', () => {
    // r1 leaves b for 2, an edge no haplotype takes, so 1 stays its own node
    const reads: InputTrack[] = [
      {
        id: 2,
        name: 'r1',
        type: 'read',
        sequence: ['b', '2'],
        sourceTrackID: 1,
        mapping_quality: 10,
      },
      {
        id: 3,
        name: 'r2',
        type: 'read',
        sequence: ['1', '3', '4', 'tail'],
        sourceTrackID: 1,
        mapping_quality: 60,
      },
    ]
    const withTail = [...run, { name: 'tail', seq: 'GGGG' }]
    const placed = (layout: TubeMapLayout) =>
      layout.nodes.flatMap(({ name, order, x }) => [{ name, order, x }])

    it('keeps node order and x across placements of one topology', () => {
      const topology = layoutTopology(withTail, runTracks, reads, {
        transform: MERGE,
      })!
      const snapshot = structuredClone(topology)
      const all = placeTubeMap(topology)
      const confident = placeTubeMap(topology, mappedAtLeast(30))
      const focused = placeTubeMap(topology, {}, { focusReadNames: ['r1'] })
      expect(confident.reads.map(r => r.name)).toEqual(['r2'])
      expect(focused.reads.map(r => r.name)).toEqual(['r1'])
      expect(placed(confident)).toEqual(placed(all))
      expect(placed(focused)).toEqual(placed(all))
      expect(topology).toEqual(snapshot)
    })

    describe('read predicates', () => {
      const mapped: InputTrack[] = [
        { name: 'low', mapping_quality: 10, read_group: 'g1', score: 5 },
        { name: 'mid', mapping_quality: 30, read_group: 'g2' },
        { name: 'high', mapping_quality: 60, sample_name: 's1' },
        { name: 'unmapped' },
        { name: 'reverse', mapping_quality: 60, is_reverse: true },
      ].map((read, i) => ({
        ...read,
        id: 10 + i,
        type: 'read',
        sequence: ['1', '3'],
        sourceTrackID: 1,
      }))
      const topology = layoutTopology(nodes, tracks, mapped)!
      const kept = (...filter: ReadPredicate[]) =>
        placeTubeMap(topology, { reads: { filter } })
          .reads.map(read => read.name)
          .toSorted()

      it('keeps the reads under an upper bound, an unset quality counting as 0', () => {
        expect(kept({ field: 'mapping_quality', lt: 60 })).toEqual([
          'low',
          'mid',
          'unmapped',
        ])
        expect(kept({ field: 'mapping_quality', lte: 10 })).toEqual([
          'low',
          'unmapped',
        ])
      })

      it('keeps the reads within every bound one predicate states', () => {
        expect(kept({ field: 'mapping_quality', gte: 10, lt: 60 })).toEqual([
          'low',
          'mid',
        ])
        expect(kept({ field: 'mapping_quality', gt: 10, lte: 30 })).toEqual([
          'mid',
        ])
        expect(kept({ field: 'score', gt: 0 })).toEqual(['low'])
      })

      it('keeps the reads of one strand, an unset strand being forward', () => {
        expect(kept({ field: 'is_reverse', equal: true })).toEqual(['reverse'])
        expect(kept({ field: 'is_reverse', equal: false })).toEqual([
          'high',
          'low',
          'mid',
          'unmapped',
        ])
        expect(
          kept({ field: 'is_reverse', oneOf: [true, false] }),
        ).toHaveLength(5)
      })

      it('keeps the reads of the read groups listed, null naming those with none', () => {
        expect(kept({ field: 'read_group', oneOf: ['g1', 'g2'] })).toEqual([
          'low',
          'mid',
        ])
        expect(kept({ field: 'read_group', oneOf: ['g2', null] })).toEqual([
          'high',
          'mid',
          'reverse',
          'unmapped',
        ])
        expect(kept({ field: 'read_group', noneOf: ['g1'] })).toEqual([
          'high',
          'mid',
          'reverse',
          'unmapped',
        ])
        expect(kept({ field: 'read_group', noneOf: ['g1', null] })).toEqual([
          'mid',
        ])
        expect(kept({ field: 'is_reverse', noneOf: [true] })).toEqual(
          kept({ field: 'is_reverse', equal: false }),
        )
        expect(kept({ field: 'sample_name', equal: null })).toHaveLength(4)
        expect(kept({ field: 'name', equal: 'mid' })).toEqual(['mid'])
      })

      it('keeps the reads every predicate keeps', () => {
        expect(
          kept(
            { field: 'mapping_quality', gte: 30 },
            { field: 'is_reverse', equal: false },
          ),
        ).toEqual(['high', 'mid'])
      })
    })

    it('lays out as placing the composed phases would', () => {
      for (const cutoff of [0, 30]) {
        const spec = { transform: MERGE, ...mappedAtLeast(cutoff) }
        expect(layoutTubeMap(withTail, runTracks, reads, spec)).toEqual(
          placeTubeMap(layoutTopology(withTail, runTracks, reads, spec)!, spec),
        )
      }
    })

    it('leaves nodes merged and ordered as the unfiltered reads have them', () => {
      const names = (layout: TubeMapLayout) => placed(layout).map(n => n.name)
      const filtered = layoutTubeMap(withTail, runTracks, reads, {
        transform: MERGE,
        ...mappedAtLeast(30),
      })!
      expect(names(filtered)).toEqual(
        names(layoutTubeMap(withTail, runTracks, reads, { transform: MERGE })!),
      )
      expect(names(filtered)).toContain('1')
    })

    it('still places a node only a filtered-out read visits', () => {
      const layout = layoutTubeMap(
        withTail,
        runTracks,
        reads,
        { transform: MERGE },
        { focusReadNames: ['r1'] },
      )!
      const [tail] = layout.nodes.filter(n => n.name === 'tail')
      expect(tail!.order).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(tail!.y)).toBe(true)
      expectFiniteGeometry(layout)
    })
  })

  describe('facets', () => {
    // Two read groups on opposite alleles, one read in no group
    const reads: InputTrack[] = [
      { id: 10, name: 'a1', sequence: ['1', '2', '4'], read_group: 'A' },
      { id: 11, name: 'a2', sequence: ['1', '2'], read_group: 'A' },
      { id: 12, name: 'b1', sequence: ['1', '3', '4'], read_group: 'B' },
      { id: 13, name: 'b2', sequence: ['-4', '-3'], read_group: 'B' },
      { id: 14, name: 'n1', sequence: ['3', '4'] },
    ].map((read, i) => ({
      ...read,
      type: 'read' as const,
      sourceTrackID: 1,
      sample_name: i < 2 ? 'S1' : 'S2',
      mapping_quality: read.name === 'b2' ? 5 : 60,
      finalNodeCoverLength: 1,
    }))
    const topology = layoutTopology(nodes, tracks, reads)!
    const placed = (layout: TubeMapLayout) =>
      layout.nodes.flatMap(({ name, order, x }) => [{ name, order, x }])
    const names = (layout: TubeMapLayout) =>
      layout.reads.map(r => r.name).sort()

    it('splits the filtered reads into one subset per value, the unset last', () => {
      const subsets = facetReads(topology, 'read_group', mappedAtLeast(10))
      expect(subsets.map(s => s.facet.key)).toEqual(['A', 'B', null])
      expect(subsets.map(s => s.reads.map(r => r.name))).toEqual([
        ['a1', 'a2'],
        ['b1'],
        ['n1'],
      ])
      expect(
        facetReads(
          topology,
          'sample_name',
          {},
          { focusReadNames: ['a1', 'n1'] },
        ).map(s => [s.facet.key, s.reads.map(r => r.name)]),
      ).toEqual([
        ['S1', ['a1']],
        ['S2', ['n1']],
      ])
    })

    it('stacks panels that partition the reads and share node order and x', () => {
      const spec = mappedAtLeast(10)
      const { panels, bounds } = placeFacets(topology, {
        ...spec,
        facet: { field: 'read_group' },
      })
      const all = placeTubeMap(topology, spec)
      expect(panels.flatMap(p => names(p.layout)).sort()).toEqual(names(all))
      for (const panel of panels) {
        expect(placed(panel.layout)).toEqual(placed(all))
        expect(panel.layout.reads.map(r => r.id)).toEqual(
          placeTubeMap(topology, spec, { panel: panel.facet }).reads.map(
            r => r.id,
          ),
        )
        expect(
          panel.layout.tracks
            .filter(t => t.type === 'haplotype')
            .map(t => t.id)
            .sort(),
        ).toEqual([0, 1])
        expectFiniteGeometry(panel.layout)
      }
      expect(panels.map(p => p.readCount)).toEqual([2, 1, 1])
      expect(panels[0]!.offsetY).toBe(0)
      for (const [above, below] of [
        [panels[0]!, panels[1]!],
        [panels[1]!, panels[2]!],
      ] as const) {
        expect(
          below.offsetY + below.layout.bounds.minY - FACET_LABEL_HEIGHT,
        ).toBe(above.offsetY + above.layout.bounds.maxY + FACET_GAP)
      }
      const last = panels[2]!
      expect(bounds.minY).toBe(
        panels[0]!.layout.bounds.minY - FACET_LABEL_HEIGHT,
      )
      expect(bounds.maxY).toBe(last.offsetY + last.layout.bounds.maxY)
    })

    it('is one panel of placeTubeMap unfaceted, or with no reads to split', () => {
      for (const [spec, host] of [
        [{}, {}],
        [{ facet: { field: 'read_group' } }, { focusReadNames: ['none'] }],
      ] as const) {
        const { panels, bounds } = placeFacets(topology, spec, host)
        expect(panels).toHaveLength(1)
        expect(panels[0]!.facet).toBeUndefined()
        expect(panels[0]!.offsetY).toBe(0)
        expect(bounds).toEqual(panels[0]!.layout.bounds)
      }
      expect(placeFacets(topology).panels[0]!.layout).toBe(
        placeTubeMap(topology),
      )
    })

    it('counts the reads of an unfaceted panel, not the bands that draw them', () => {
      for (const spec of [
        { reads: { stat: 'band' } },
        { tubes: { stat: 'band' } },
      ] as const) {
        const banded = layoutTopology(nodes, tracks, reads, spec)!
        const count = (placement: TubeMapSpec) =>
          placeFacets(banded, placement).panels.map(panel => panel.readCount)
        expect(placeTubeMap(banded).reads.length).not.toBe(5)
        expect(count({})).toEqual([5])
        expect(count(mappedAtLeast(10))).toEqual([4])
        expect(count({ facet: { field: 'read_group' } })).toEqual([2, 2, 1])
      }
      const unread = layoutTopology(nodes, tracks, [], {
        tubes: { stat: 'band' },
      })!
      expect(placeFacets(unread).panels[0]!.readCount).toBe(0)
    })

    it('keeps read band ids unique across panels, and haplotype bands shared', () => {
      const banded = layoutTopology(nodes, tracks, reads, {
        tubes: { stat: 'band' },
        reads: { stat: 'band' },
      })!
      const { panels } = placeFacets(banded, {
        facet: { field: 'sample_name' },
      })
      expect(panels).toHaveLength(2)
      const ofKind = (haplotype: boolean) =>
        panels.map(p =>
          p.layout.reads
            .filter(r => (r.haplotypeShare !== undefined) === haplotype)
            .map(r => r.id),
        )
      const readBands = ofKind(false).flat()
      expect(readBands.length).toBeGreaterThan(2)
      expect(new Set(readBands).size).toBe(readBands.length)
      const [first, second] = ofKind(true)
      expect(first!.length).toBeGreaterThan(0)
      expect(second).toEqual(first)
    })

    describe('by haplotype sample', () => {
      // HG1 is heterozygous at the bubble, HG2 carries the alternate, and one
      // haplotype has no PanSN name
      const samples: InputTrack[] = [
        {
          id: 0,
          name: 'GRCh38#0#chr1',
          sequence: ['1', '2', '4'],
          sourceTrackID: 0,
          indexOfFirstBase: 1,
        },
        { id: 1, name: 'HG2#1#chr1', sequence: ['1', '3', '4'] },
        { id: 2, name: 'HG1#1#chr1', sequence: ['1', '3', '4'] },
        { id: 3, name: 'HG1#2#chr1', sequence: ['1', '2', '4'] },
        { id: 4, name: 'Track X', sequence: ['1', '3', '4'] },
        { id: 5, name: 'HG1#2#chr1', sequence: ['1', '2'] },
      ].map(track => ({ sourceTrackID: 0, ...track }))
      const haplotypes = (layout: TubeMapLayout) =>
        layout.tracks
          .filter(t => t.type === 'haplotype')
          .map(t => t.name)
          .sort()
      const withReads = layoutTopology(nodes, samples, reads)!
      const spec: TubeMapSpec = {
        ...mappedAtLeast(10),
        facet: { field: 'sample' },
      }

      it('splits the haplotypes beside the reference by sample, the unnamed last, and puts the reads after', () => {
        const subsets = facetSamples(withReads, spec)
        expect(subsets.map(s => s.facet)).toEqual([
          { field: 'sample', key: 'HG1' },
          { field: 'sample', key: 'HG2' },
          { field: 'sample', key: null },
          { field: 'sample', reads: true },
        ])
        expect(subsets.map(s => s.tracks.map(t => t.name))).toEqual([
          ['GRCh38#0#chr1', 'HG1#1#chr1', 'HG1#2#chr1', 'HG1#2#chr1'],
          ['GRCh38#0#chr1', 'HG2#1#chr1'],
          ['GRCh38#0#chr1', 'Track X'],
          ['GRCh38#0#chr1'],
        ])
        expect(subsets.map(s => s.reads.map(r => r.name))).toEqual([
          [],
          [],
          [],
          ['a1', 'a2', 'b1', 'n1'],
        ])
      })

      it('stacks panels that keep the reference and share node order and x', () => {
        const { panels } = placeFacets(withReads, spec)
        const all = placeTubeMap(withReads, spec)
        expect(panels.map(p => haplotypes(p.layout))).toEqual([
          ['GRCh38#0#chr1', 'HG1#1#chr1', 'HG1#2#chr1', 'HG1#2#chr1'],
          ['GRCh38#0#chr1', 'HG2#1#chr1'],
          ['GRCh38#0#chr1', 'Track X'],
          ['GRCh38#0#chr1'],
        ])
        expect(panels.map(p => p.haplotypeCount)).toEqual([2, 1, 1, 0])
        expect(placeFacets(withReads).panels[0]!.haplotypeCount).toBe(4)
        expect(panels.map(p => p.readCount)).toEqual([0, 0, 0, 4])
        expect(names(panels[3]!.layout)).toEqual(names(all))
        for (const panel of panels) {
          expect(placed(panel.layout)).toEqual(placed(all))
          expect(panel.layout.trackForRuler).toBe('GRCh38#0#chr1')
          expectFiniteGeometry(panel.layout)
        }
        for (const [above, below] of [
          [panels[0]!, panels[1]!],
          [panels[2]!, panels[3]!],
        ] as const) {
          expect(
            below.offsetY + below.layout.bounds.minY - FACET_LABEL_HEIGHT,
          ).toBe(above.offsetY + above.layout.bounds.maxY + FACET_GAP)
        }
      })

      it('places each panel as placeTubeMap does its facet', () => {
        for (const panel of placeFacets(withReads, spec).panels) {
          const alone = placeTubeMap(withReads, spec, { panel: panel.facet })
          expect(haplotypes(alone)).toEqual(haplotypes(panel.layout))
          expect(alone.shapes).toEqual(panel.layout.shapes)
        }
      })

      it("bands each panel's haplotypes by their share of the panel, under ids unique across the stack", () => {
        const banded = layoutTopology(nodes, samples, [], {
          tubes: { stat: 'band' },
        })!
        const { panels } = placeFacets(banded, { facet: { field: 'sample' } })
        const shares = panels.map(p =>
          p.layout.reads
            .map(band => {
              const [from, to] = band.sequence
              const { count, total } = band.haplotypeShare!
              return `${from}>${to} ${count}/${total}`
            })
            .sort(),
        )
        expect(shares).toEqual([
          ['1>2 1/2', '1>3 1/2', '2>4 1/2', '3>4 1/2'],
          ['1>3 1/1', '3>4 1/1'],
          ['1>3 1/1', '3>4 1/1'],
        ])
        const ids = panels.flatMap(p => p.layout.reads.map(band => band.id))
        expect(new Set(ids).size).toBe(ids.length)
        expect(
          new Set(panels.flatMap(p => [...p.layout.bandMeta.keys()])),
        ).toEqual(new Set(ids))
      })

      it("counts in each panel the haplotypes its bands' shares are of, one in pieces once and a deduplicated walk by its count", () => {
        const counts = [3, undefined, 4, 2, 6, 5]
        const counted = samples.map((track, i) => ({
          ...track,
          ...(counts[i] !== undefined && { count: counts[i] }),
        }))
        const banded = layoutTopology(nodes, counted, reads, {
          tubes: { stat: 'band' },
        })!
        const totals = (facet: TubeMapSpec['facet']) =>
          placeFacets(banded, { facet }).panels.map(panel => [
            panel.haplotypeCount,
            panel.layout.banded.tubes?.total ?? 0,
          ])
        // HG1#1's 4, the larger of HG1#2's 2 and 5, then HG2#1 and Track X's
        // 6, and the 2 haplotypes identical to the reference
        expect(totals(undefined)).toEqual([[18, 18]])
        // HG1 has two haplotypes, whatever other samples' share its walks
        expect(totals({ field: 'sample' })).toEqual([
          [2, 2],
          [1, 1],
          [6, 6],
          [0, 0],
        ])
        const bands = placeTubeMap(banded).reads.filter(r => r.haplotypeShare)
        const across = (edge: string) =>
          bands.find(band => band.sequence.join('>') === edge)!.haplotypeShare
        // both pieces of HG1#2 cross the first edge, and only the smaller the next
        expect(across('1>2')).toEqual({ count: 5 + 2, total: 18 })
        expect(across('2>4')).toEqual({ count: 2 + 2, total: 18 })
      })

      it('is one panel with no haplotype beside the reference', () => {
        const alone = layoutTopology(nodes, samples.slice(0, 1), reads)!
        const { panels } = placeFacets(alone, spec)
        expect(panels).toHaveLength(1)
        expect(panels[0]!.facet).toBeUndefined()
        expect(panels[0]!.haplotypeCount).toBe(0)
      })

      describe('by lifted walk', () => {
        const byWalk = (walks?: string[]): TubeMapSpec => ({
          ...mappedAtLeast(10),
          facet: { field: 'walk' },
          ...(walks === undefined
            ? {}
            : { walks: walks.map(name => ({ name })) }),
        })

        it('gives each lifted walk a panel of every haplotype, in the order listed, and puts the reads after', () => {
          const subsets = facetWalks(withReads, byWalk(['Track X', 'HG2#1']))
          expect(subsets.map(s => s.facet)).toEqual([
            { field: 'walk', key: 'Track X' },
            { field: 'walk', key: 'HG2#1#chr1' },
            { field: 'walk', reads: true },
          ])
          expect(subsets[0]!.tracks).toBe(withReads.tracks)
          expect(subsets.map(s => s.reads.map(r => r.name))).toEqual([
            [],
            [],
            ['a1', 'a2', 'b1', 'n1'],
          ])
          expect(subsets[2]!.tracks.map(t => t.name)).toEqual(['GRCh38#0#chr1'])
        })

        it('is one panel where `walks` lifts fewer than two walks', () => {
          for (const walks of [undefined, [], ['HG1#1'], ['HG1', 'HG9']]) {
            expect(facetWalks(withReads, byWalk(walks))).toEqual([])
            expect(
              placeFacets(withReads, byWalk(walks)).panels.map(p => p.facet),
            ).toEqual([undefined])
          }
        })

        it('places no reads panel where no read is kept', () => {
          const lifted = byWalk(['Track X', 'HG2#1'])
          const bare = layoutTopology(nodes, samples, [])!
          expect(facetWalks(bare, lifted).map(s => s.facet)).toEqual([
            { field: 'walk', key: 'Track X' },
            { field: 'walk', key: 'HG2#1#chr1' },
          ])
          expect(
            facetWalks(withReads, lifted, { focusReadNames: [] }),
          ).toHaveLength(2)
          expect(
            facetWalks(withReads, lifted, { focusReadNames: ['b1'] }).map(s =>
              s.reads.map(r => r.name),
            ),
          ).toEqual([[], [], ['b1']])
        })

        it('gives a walk one panel however many names lift it', () => {
          expect(
            facetWalks(
              withReads,
              byWalk(['HG2#1', 'Track X', 'HG2#1#chr1']),
            ).map(s => ('key' in s.facet ? s.facet.key : 'reads')),
          ).toEqual(['HG2#1#chr1', 'Track X', 'reads'])
        })

        it('stacks panels that share node order and x', () => {
          const lifted = byWalk(['HG1#1', 'Track X'])
          const { panels } = placeFacets(withReads, lifted)
          const all = placeTubeMap(withReads, lifted)
          expect(panels.map(p => p.facet)).toEqual([
            { field: 'walk', key: 'HG1#1#chr1' },
            { field: 'walk', key: 'Track X' },
            { field: 'walk', reads: true },
          ])
          expect(haplotypes(panels[0]!.layout)).toEqual(
            haplotypes(placeTubeMap(withReads, {}, { focusReadNames: [] })),
          )
          for (const panel of panels) {
            expect(placed(panel.layout)).toEqual(placed(all))
            const alone = placeTubeMap(withReads, lifted, {
              panel: panel.facet,
            })
            expect(alone.shapes).toEqual(panel.layout.shapes)
          }
        })

        it('lifts a walk by its whole name, or the one walk a PanSN prefix begins', () => {
          expect(
            liftedWalkNames(
              ['Track X', 'HG2#1', 'HG1', 'HG9'],
              withReads.tracks.map(t => t.name!),
            ),
          ).toEqual({
            walks: ['Track X', 'HG2#1#chr1'],
            lifted: ['Track X', 'HG2#1#chr1'],
            unmatched: ['HG1', 'HG9'],
          })
        })

        it('lifts no walk that a name begins without a `#` after it', () => {
          const circles = ['Circ1', 'Circ10']
          expect(liftedWalkNames(['Circ1'], circles)).toEqual({
            walks: ['Circ1'],
            lifted: ['Circ1'],
            unmatched: [],
          })
          expect(liftedWalkNames(['Circ'], circles).unmatched).toEqual(['Circ'])
        })

        it('lifts a walk once however many names lift it', () => {
          expect(
            liftedWalkNames(
              ['HG2#1', 'HG2#1#chr1', 'HG2#1'],
              withReads.tracks.map(t => t.name!),
            ),
          ).toEqual({
            walks: ['HG2#1#chr1'],
            lifted: ['HG2#1#chr1'],
            unmatched: [],
          })
        })

        it('lifts every piece of a walk, by the name of any piece or of the walk', () => {
          const pieces = [
            'HG1#1#ctg#0',
            'HG1#1#ctg#5000',
            'K12#1#chr:100-200',
            'B97#0#chr8#145994[348002-349740]',
          ]
          const both = ['HG1#1#ctg#0', 'HG1#1#ctg#5000']
          for (const name of [...both, 'HG1#1#ctg', 'HG1#1']) {
            expect(liftedWalkNames([name], pieces)).toEqual({
              walks: ['HG1#1#ctg'],
              lifted: both,
              unmatched: [],
            })
          }
          expect(
            liftedWalkNames(['K12#1#chr', 'B97#0#chr8:1-5'], pieces),
          ).toEqual({
            walks: ['K12#1#chr', 'B97#0#chr8'],
            lifted: ['K12#1#chr:100-200', 'B97#0#chr8#145994[348002-349740]'],
            unmatched: [],
          })
        })

        it('holds reads in the reads panel alone', () => {
          const read = { read_group: 'A' }
          expect(facetHoldsRead({ field: 'walk', key: 'Track X' }, read)).toBe(
            false,
          )
          expect(facetHoldsRead({ field: 'walk', reads: true }, read)).toBe(
            true,
          )
        })
      })

      it('holds reads in the reads panel alone', () => {
        const read = { read_group: 'A', sample_name: 'S1' }
        expect(facetHoldsRead({ field: 'sample', key: 'HG1' }, read)).toBe(
          false,
        )
        expect(facetHoldsRead({ field: 'sample', reads: true }, read)).toBe(
          true,
        )
        expect(facetHoldsRead({ field: 'read_group', key: 'A' }, read)).toBe(
          true,
        )
        expect(facetHoldsRead({ field: 'sample_name', key: null }, read)).toBe(
          false,
        )
        expect(facetHoldsRead({ field: 'sample_name', key: null }, {})).toBe(
          true,
        )
      })
    })
  })

  it('bands haplotypes by edge, keeping track 0 as the reference', () => {
    const fourWay: InputTrack[] = [
      { id: 0, name: 'ref', sequence: ['1', '2', '4'], sourceTrackID: 0 },
      // No `name`: with no track carrying a ruler coordinate,
      // trackForRuler is undefined too, so a naive
      // `findIndex(t => t.name === trackForRuler)` would match this track
      // by coincidence instead of falling back to track 0.
      { id: 1, sequence: ['1', '2', '4'], sourceTrackID: 0 },
      { id: 2, name: 'alt2', sequence: ['1', '2', '4'], sourceTrackID: 0 },
      { id: 3, name: 'alt3', sequence: ['1', '3', '4'], sourceTrackID: 0 },
    ]
    const layout = layoutTubeMap(nodes, fourWay, [], {
      tubes: { stat: 'band' },
    })!
    const haplotypes = layout.tracks.filter(t => t.type === 'haplotype')
    expect(haplotypes.map(t => t.id)).toEqual([0])
    expect(layout.bandMeta.size).toBeGreaterThan(0)
    layout.nodes.forEach(node => {
      expect(nodeOutlinePath(node)).not.toContain('NaN')
    })
  })

  describe('stats', () => {
    // Three haplotypes over the bubble and reads on both alleles
    const threeWay: InputTrack[] = [
      ...tracks,
      { id: 2, name: 'alt2', sequence: ['1', '3', '4'], sourceTrackID: 0 },
    ]
    const reads: InputTrack[] = [
      { id: 10, name: 'r1', sequence: ['1', '2', '4'] },
      { id: 11, name: 'r2', sequence: ['1', '3'] },
      { id: 12, name: 'r3', sequence: ['-4', '-3'] },
      { id: 13, name: 'r4', sequence: ['2', '4'] },
    ].map(read => ({
      ...read,
      type: 'read' as const,
      sourceTrackID: 1,
      finalNodeCoverLength: 1,
    }))
    const layered = (readStat?: 'band') =>
      layoutTubeMap(nodes, threeWay, reads, {
        tubes: { stat: 'band' },
        reads: { stat: readStat },
      })!
    const bands = (layout: TubeMapLayout) =>
      layout.reads.filter(r => r.haplotypeShare !== undefined)

    it('bands the haplotypes with the reads on screen', () => {
      const layout = layered()
      expect(layout.banded.tubes).toEqual({
        unit: 'haplotype',
        total: 2,
        reverse: false,
      })
      expect(layout.banded.reads).toBeUndefined()
      expect(
        layout.tracks.filter(t => t.type === 'haplotype').map(t => t.id),
      ).toEqual([0])
      expect(bands(layout).length).toBeGreaterThan(0)
      expect(
        layout.reads
          .filter(r => r.haplotypeShare === undefined)
          .map(r => r.name)
          .sort(),
      ).toEqual(['r1', 'r2', 'r3', 'r4'])
    })

    it('keeps band ids and labels apart when both parts band', () => {
      const layout = layered('band')
      expect(layout.banded.tubes?.total).toBe(2)
      expect(layout.banded.reads).toEqual({
        unit: 'read',
        total: 4,
        reverse: false,
      })
      const ids = layout.reads.map(r => r.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect([...layout.bandMeta.keys()].sort()).toEqual([...ids].sort())
      const labelOf = (id: number) => layout.bandMeta.get(id)!.label
      for (const band of layout.reads) {
        expect(labelOf(band.id)).toMatch(
          band.haplotypeShare === undefined ? / reads?: / : / haplotypes? \(/,
        )
      }
    })

    it('draws a band as wide in a panel or under a read filter as in the whole view', () => {
      const counted: InputTrack[] = [
        { name: 'GRCh38#0#chr1', sequence: ['1', '2', '4'] },
        { name: 'HG1#1#chr1', count: 2, sequence: ['1', '3', '4'] },
        { name: 'HG2#1#chr1', count: 40, sequence: ['1', '2', '4'] },
      ].map((track, id) => ({ ...track, id, sourceTrackID: 0 }))
      const grouped: InputTrack[] = [
        { sequence: ['1', '3'], read_group: 'few', mapping_quality: 60 },
        ...Array.from({ length: 4 }, () => ({
          sequence: ['1', '2'],
          read_group: 'many',
          mapping_quality: 5,
        })),
      ].map((read, i) => ({
        ...read,
        id: 10 + i,
        type: 'read',
        sourceTrackID: 1,
        finalNodeCoverLength: 1,
      }))
      const topology = layoutTopology(nodes, counted, grouped, {
        tubes: { stat: 'band' },
        reads: { stat: 'band' },
      })!
      const widths = (layout: TubeMapLayout) =>
        Object.fromEntries(
          layout.reads.map(band => [
            `${band.haplotypeShare ? 'haplotype' : 'read'} ${band.sequence.join(' ')}`,
            band.width,
          ]),
        )
      const whole = widths(placeTubeMap(topology))
      expect(new Set(Object.values(whole)).size).toBeGreaterThan(2)
      const subsets = [
        placeTubeMap(topology, mappedAtLeast(10)),
        ...(['sample', 'read_group'] as const).flatMap(field =>
          placeFacets(topology, { facet: { field } }).panels.map(
            panel => panel.layout,
          ),
        ),
      ]
      expect(subsets).toHaveLength(6)
      for (const layout of subsets) {
        expect(Object.keys(widths(layout)).length).toBeGreaterThan(0)
        expect(whole).toMatchObject(widths(layout))
      }
      // a topology that carries no measurement scales to the bands it places
      const alone = widths(
        placeTubeMap(
          structuredClone(topology),
          {},
          { panel: { field: 'sample', key: 'HG1' } },
        ),
      )
      expect(alone['haplotype 1 3']).toBeGreaterThan(whole['haplotype 1 3']!)
    })

    describe('a reference walk that stands for five haplotypes', () => {
      const deduplicated: InputTrack[] = [
        { name: 'ref', count: 5, sequence: ['1', '2', '4'] },
        { name: 'HG1#1#chr1', sequence: ['1', '3', '4'] },
        { name: 'HG2#1#chr1', sequence: ['1', '3', '4'] },
      ].map((track, id) => ({ ...track, id, sourceTrackID: 0 }))
      const topology = layoutTopology(nodes, deduplicated, reads, {
        tubes: {
          stat: 'band',
          encoding: {
            strokeWidth: { field: 'count', scale: { type: 'linear' } },
          },
        },
      })!
      const labels = (layout: TubeMapLayout) =>
        [...layout.bandMeta.values()].map(meta => meta.label)
      const laneWidth = (layout: TubeMapLayout) =>
        layout.tracks.find(track => track.name === 'ref')!.width
      const facets = (field: 'sample' | 'walk') =>
        placeFacets(topology, {
          facet: { field },
          walks: [{ name: 'HG1#1#chr1' }, { name: 'HG2#1#chr1' }],
        }).panels

      it('draws the reference as one haplotype and its four duplicates as bands', () => {
        const layout = placeTubeMap(topology)
        expect(laneWidth(layout)).toBe(15)
        const underLog = (tubes: TubeMapSpec['tubes']) =>
          laneWidth(layoutTubeMap(nodes, deduplicated, [], { tubes })!)
        expect(underLog({})).toBe(10)
        expect(underLog({ stat: 'band' })).toBe(15)
        expect(
          underLog({
            stat: 'band',
            encoding: {
              strokeWidth: { scale: { invalid: 9 } },
            },
          }),
        ).toBe(9)
        expect(layout.banded.tubes?.total).toBe(6)
        expect(labels(layout)).toEqual([
          '2 haplotypes (33%): Node 1 → Node 3',
          '2 haplotypes (33%): Node 3 → Node 4',
          '4 haplotypes (67%): Node 1 → Node 2',
          '4 haplotypes (67%): Node 2 → Node 4',
        ])
      })

      it('bands the duplicates in no panel that holds some of the haplotypes', () => {
        const panels = facets('sample')
        expect(panels.map(panel => panel.layout.banded.tubes?.total)).toEqual([
          1,
          1,
          undefined,
        ])
        expect(panels.map(panel => labels(panel.layout))).toEqual([
          [
            '1 haplotype (100%): Node 1 → Node 3',
            '1 haplotype (100%): Node 3 → Node 4',
          ],
          [
            '1 haplotype (100%): Node 1 → Node 3',
            '1 haplotype (100%): Node 3 → Node 4',
          ],
          [],
        ])
        expect(panels.map(panel => laneWidth(panel.layout))).toEqual([
          15, 15, 15,
        ])
      })

      it('bands them in no panel of the only sample there is, with reads or without', () => {
        const oneSample = deduplicated.filter(
          track => !track.name!.startsWith('HG2'),
        )
        for (const its of [[], reads]) {
          const only = layoutTopology(nodes, oneSample, its, {
            tubes: { stat: 'band' },
          })!
          const bands = [
            '1 haplotype (100%): Node 1 → Node 3',
            '1 haplotype (100%): Node 3 → Node 4',
          ]
          const [panel] = placeFacets(only, {
            facet: { field: 'sample' },
          }).panels
          expect(labels(panel!.layout)).toEqual(bands)
          expect(
            labels(placeTubeMap(only, {}, { panel: panel!.facet })),
          ).toEqual(bands)
          expect(placeTubeMap(only).banded.tubes?.total).toBe(5)
        }
      })

      it('names one band by each id across the panels of a facet', () => {
        for (const field of ['sample', 'walk'] as const) {
          const named = new Map<number, Set<string>>()
          for (const { layout } of facets(field)) {
            for (const [id, { label }] of layout.bandMeta) {
              named.set(id, (named.get(id) ?? new Set()).add(label))
            }
          }
          expect(named.size).toBeGreaterThan(0)
          expect([...named.values()].every(of => of.size === 1)).toBe(true)
        }
      })
    })

    it('runs haplotype band ids on into a reads panel that bands a second reference', () => {
      const tworefs: InputTrack[] = [
        { name: 'first', sequence: ['1', '2', '4'] },
        { name: 'ruler', sequence: ['1', '2', '4'], indexOfFirstBase: 1 },
        { name: 'HG1#1#chr1', sequence: ['1', '3', '4'] },
        { name: 'HG2#1#chr1', sequence: ['1', '3', '4'] },
      ].map((track, id) => ({ ...track, id, sourceTrackID: 0 }))
      const { panels } = placeFacets(
        layoutTopology(nodes, tworefs, reads, { tubes: { stat: 'band' } })!,
        {
          facet: { field: 'walk' },
          walks: [{ name: 'HG1#1#chr1' }, { name: 'HG2#1#chr1' }],
        },
      )
      const [one, two, readsPanel] = panels.map(panel => [
        ...panel.layout.bandMeta.keys(),
      ])
      expect(one!.length).toBeGreaterThan(0)
      expect(two).toEqual(one)
      expect(readsPanel!.length).toBeGreaterThan(0)
      expect(readsPanel!.filter(id => one!.includes(id))).toEqual([])
    })

    it('stacks the reads under the banded haplotypes without overlapping a node', () => {
      for (const layout of [layered(), layered('band')]) {
        const placedNodes = layout.nodes.filter(n => n.order >= 0)
        for (const a of placedNodes) {
          for (const b of placedNodes) {
            if (a !== b && a.order === b.order) {
              const [top, bottom] = a.y < b.y ? [a, b] : [b, a]
              expect(top.y + top.contentHeight).toBeLessThanOrEqual(bottom.y)
            }
          }
        }
        // in each node, every band sits above every read
        placedNodes.forEach(node => {
          const index = layout.nodes.indexOf(node)
          const inNode = layout.reads.flatMap(read =>
            read.path
              .filter(segment => segment.node === index)
              .map(segment => ({ read, y: segment.y! })),
          )
          for (const { read, y } of inNode) {
            expect(y).toBeGreaterThanOrEqual(node.y)
            expect(y + read.width).toBeLessThanOrEqual(
              node.y + node.contentHeight,
            )
          }
          const bandsEnd = maxOf(
            inNode
              .filter(s => s.read.haplotypeShare)
              .map(s => s.y + s.read.width),
          )
          const readsStart = minOf(
            inNode.filter(s => !s.read.haplotypeShare).map(s => s.y),
          )
          expect(bandsEnd).toBeLessThanOrEqual(readsStart)
        })
        expectFiniteGeometry(layout)
      }
    })
  })

  it('draws node widths on a log scale unless the spec states another, as the graph grammar does', () => {
    const widths = (spec: TubeMapSpec) =>
      layoutTubeMap(nodes, tracks, [], spec)!.nodes.flatMap(n => [n.pixelWidth])
    const byWidth = (width: NodeWidth) =>
      widths({ nodes: { encoding: { width } } })
    expect(widths({})).toEqual(byWidth({ scale: { type: 'log' } }))
    expect(widths({})).not.toEqual(byWidth({ scale: { type: 'identity' } }))
    expect(byWidth({ scale: { type: 'identity' } })).toEqual(
      nodes.map(n => Math.round(8.401 * (n.seq!.length - 1))),
    )
  })

  describe('topologySpec', () => {
    const spec: TubeMapSpec = {
      transform: MERGE,
      nodes: { encoding: { width: { scale: { type: 'log' } } } },
      tubes: { stat: 'band' },
      reads: {
        show: true,
        stat: 'band',
        filter: [{ field: 'mapping_quality', gte: 30 }],
      },
      facet: { field: 'read_group' },
    }

    it('keeps the parts a topology reads and leaves placement its own', () => {
      expect(topologySpec(spec)).toEqual({
        transform: MERGE,
        nodes: spec.nodes,
        tubes: spec.tubes,
        reads: { show: true, stat: 'band' },
      })
      expect(topologySpec({ facet: { field: 'sample' } })).toEqual({})
    })

    it('lays out one topology for every placement of it', () => {
      expect(layoutTopology(nodes, tracks, [], spec)).toEqual(
        layoutTopology(nodes, tracks, [], topologySpec(spec)),
      )
    })
  })
})

describe('a band beside a wider node of its column', () => {
  const nodes = [
    { name: 'a', sequenceLength: 100 },
    { name: 'narrow', sequenceLength: 1 },
    { name: 'wide', sequenceLength: 200_000 },
    { name: 'd', sequenceLength: 100 },
  ]
  const track = (id: number, sequence: string[]) => ({
    id,
    name: `t${id}`,
    sequence,
    sourceTrackID: 0,
  })

  it.each([
    ['forward', ['a', 'narrow', 'd']],
    ['backward', ['-d', '-narrow', '-a']],
  ])(
    'runs %s from its own node to the next with no gap over the rest of the column',
    (_, sequence) => {
      const layout = layoutTubeMap(
        nodes,
        [
          track(0, ['a', 'narrow', 'd']),
          track(1, sequence),
          track(2, ['a', 'wide', 'd']),
        ],
        [],
        { tubes: { stat: 'band' } },
      )!
      const narrow = layout.nodes[layout.nodeMap.get('narrow')!]!
      const d = layout.nodes[layout.nodeMap.get('d')!]!
      const wide = layout.nodes[layout.nodeMap.get('wide')!]!
      const own = narrow.x + narrow.pixelWidth
      expect(wide.x + wide.pixelWidth).toBeGreaterThan(own)
      const spans = layout.shapes.rectangles.filter(
        ({ id, yStart }) =>
          layout.bandMeta.has(id) &&
          yStart >= narrow.y &&
          yStart < narrow.y + narrow.contentHeight,
      )
      expect(
        spans.some(({ xStart, xEnd }) => xStart <= own && xEnd >= d.x),
      ).toBe(true)
    },
  )
})
