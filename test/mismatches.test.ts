import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { layoutTubeMap, mirroredMismatch } from '../src/layout.ts'
import { readMismatches } from '../src/mismatches.ts'

import type { InputNode, InputTrack, Mismatch } from '../src/types.ts'

const nodes: InputNode[] = [
  { name: '1', seq: 'ACGT' },
  { name: '2', seq: 'A' },
  { name: '3', seq: 'G' },
  { name: '4', seq: 'TTGCA' },
]
const tracks: InputTrack[] = [
  { id: 0, name: 'ref', sequence: ['1', '2', '4'], sourceTrackID: 0 },
  { id: 1, name: 'alt', sequence: ['1', '3', '4'], sourceTrackID: 0 },
]

const edits: Mismatch[] = [
  { type: 'substitution', pos: 1, seq: 'C' },
  { type: 'deletion', pos: 3, length: 2 },
  { type: 'insertion', pos: 5, seq: 'AA' },
]

function readThrough4(sequence: string[]): InputTrack {
  return {
    id: 10,
    name: 'r1',
    type: 'read',
    sequence,
    sourceTrackID: 1,
    firstNodeOffset: 0,
    finalNodeCoverLength: 5,
    sequenceNew: [
      { nodeName: sequence[0]!, mismatches: [] },
      { nodeName: sequence[1]!, mismatches: edits },
    ],
  }
}

function layoutWith(read: InputTrack) {
  const layout = layoutTubeMap(nodes, tracks, [read])!
  const node4 = layout.nodes[layout.nodeMap.get('4')!]!
  // a node's bases span 4px past its x extent on each side
  const base = (pos: number) => node4.x - 4 + (pos / 5) * (node4.pixelWidth + 8)
  return { layout, node4, base }
}

describe('readMismatches', () => {
  it('marks a soft clip by the visit an insertion is on, where visits with no edit are left out', () => {
    const through = (at: string, pos: number, covered = 5) => {
      const entries = ['1', '2', '4'].map(nodeName => ({
        nodeName,
        mismatches:
          nodeName === at ? [{ type: 'insertion', pos, seq: 'GG' }] : [],
      })) satisfies InputTrack['sequenceNew']
      const softClips = (sequenceNew: InputTrack['sequenceNew']) =>
        readMismatches(
          layoutTubeMap(nodes, tracks, [
            {
              id: 5,
              name: 'r',
              sequence: ['1', '2', '4'],
              sourceTrackID: 1,
              firstNodeOffset: 0,
              finalNodeCoverLength: covered,
              sequenceNew: sequenceNew!,
            },
          ])!,
        ).map(({ softClip }) => softClip)
      const [listed, edited] = [
        softClips(entries),
        softClips(entries.filter(({ mismatches }) => mismatches.length > 0)),
      ]
      expect(edited).toEqual(listed)
      return listed
    }
    expect(through('1', 0)).toEqual([true])
    expect(through('2', 0)).toEqual([false])
    expect(through('2', 1, 1)).toEqual([false])
    expect(through('4', 0)).toEqual([false])
    expect(through('4', 5)).toEqual([true])
  })

  it('places each edit at its bases within the node, on the read', () => {
    const { layout, node4, base } = layoutWith(readThrough4(['1', '4']))
    const [sub, del, ins] = readMismatches(layout)
    expect(sub).toMatchObject({ type: 'substitution', seq: 'C' })
    expect(sub!.x).toBeCloseTo(base(1))
    expect(sub!.xEnd).toBeCloseTo(base(2))
    expect(del!.x).toBeCloseTo(base(3))
    expect(del!.xEnd).toBeCloseTo(base(5))
    expect(ins).toMatchObject({ type: 'insertion', softClip: true })
    expect(ins!.x).toBeCloseTo(base(5))
    const visit = layout.reads[0]!.path.find(
      s => s.node === layout.nodeMap.get('4'),
    )
    expect(sub!.y).toBe(visit!.y)
    expect(sub!.nodeY).toBe(node4.y)
    expect(sub!.height).toBe(layout.reads[0]!.width)
  })

  it('counts a reverse visit from the node’s right end', () => {
    const { layout, base } = layoutWith(readThrough4(['1', '-4']))
    const visit = layout.reads[0]!.path.find(
      s => s.node === layout.nodeMap.get('4'),
    )
    expect(visit?.isForward).toBe(false)
    const [sub, del] = readMismatches(layout)
    expect(sub).toMatchObject({ type: 'substitution', seq: 'G' })
    expect(sub!.x).toBeCloseTo(base(3))
    expect(del!.x).toBeCloseTo(base(0))
    expect(del!.xEnd).toBeCloseTo(base(2))
  })

  it('places an edit on the visit it belongs to when a read revisits a node', () => {
    const read: InputTrack = {
      ...readThrough4(['1', '4', '4']),
      sequenceNew: [
        { nodeName: '1', mismatches: [] },
        { nodeName: '4', mismatches: [] },
        { nodeName: '4', mismatches: [edits[0]!] },
      ],
    }
    const { layout } = layoutWith(read)
    const visits = layout.reads[0]!.path.filter(
      s => s.node === layout.nodeMap.get('4'),
    )
    expect(visits[0]!.y).not.toBe(visits[1]!.y)
    const [sub] = readMismatches(layout)
    expect(sub!.y).toBe(visits[1]!.y)
  })

  it('marks an insertion at base 0 a soft clip when the read states no first offset', () => {
    const { firstNodeOffset: _, ...unset } = readThrough4(['4', '1'])
    const read: InputTrack = {
      ...unset,
      sequenceNew: [
        {
          nodeName: '4',
          mismatches: [
            { type: 'insertion', pos: 0, seq: 'AA' },
            { type: 'insertion', pos: 2, seq: 'AA' },
          ],
        },
        { nodeName: '1', mismatches: [] },
      ],
    }
    const { layout } = layoutWith(read)
    expect(readMismatches(layout).map(m => m.softClip)).toEqual([true, false])
  })

  it('walks a read’s path once however many nodes carry an edit', () => {
    const chain: InputNode[] = Array.from({ length: 200 }, (_, i) => ({
      name: `n${i}`,
      seq: 'ACGT',
    }))
    const sequence = chain.map(node => node.name)
    const layout = layoutTubeMap(
      chain,
      [{ id: 0, sequence, sourceTrackID: 0 }],
      [
        {
          id: 1,
          type: 'read',
          sequence,
          sourceTrackID: 1,
          finalNodeCoverLength: 4,
          sequenceNew: sequence.map(nodeName => ({
            nodeName,
            mismatches: [{ type: 'substitution', pos: 1, seq: 'T' }],
          })),
        },
      ],
    )!
    const read = layout.reads[0]!
    let looks = 0
    read.path = new Proxy(read.path, {
      get(path, key, receiver) {
        looks += typeof key === 'string' && /^\d+$/.test(key) ? 1 : 0
        return Reflect.get(path, key, receiver)
      },
    })
    expect(readMismatches(layout)).toHaveLength(200)
    expect(looks).toBeLessThan(4 * read.path.length)
  })

  it('places every brca1 read edit inside its node', () => {
    const fixture = JSON.parse(
      readFileSync(new URL('fixtures/brca1.json', import.meta.url), 'utf8'),
    ) as { nodes: InputNode[]; tracks: InputTrack[]; reads: InputTrack[] }
    const layout = layoutTubeMap(fixture.nodes, fixture.tracks, fixture.reads)!
    const placed = readMismatches(layout)
    expect(placed.length).toBeGreaterThan(0)
    const extents = layout.nodes.flatMap(n => [
      { y: n.y, left: n.x - 4, right: n.x + n.pixelWidth + 4 },
    ])
    for (const m of placed) {
      const inside = extents.some(
        n =>
          n.y === m.nodeY && m.x >= n.left - 1e-9 && m.xEnd <= n.right + 1e-9,
      )
      expect(inside).toBe(true)
      expect(m.xEnd).toBeGreaterThanOrEqual(m.x)
    }
  })
})

describe('mirroredMismatch', () => {
  it('measures an insertion from the far end of the node', () => {
    const mm = mirroredMismatch({ type: 'insertion', pos: 2, seq: 'AC' }, 10)
    expect(mm).toMatchObject({ pos: 8, seq: 'GT' })
  })

  it('moves a deletion back by its length', () => {
    const mm = mirroredMismatch({ type: 'deletion', pos: 2, length: 3 }, 10)
    expect(mm.pos).toBe(5)
  })

  it('moves a substitution back by its length and reverse-complements it', () => {
    const mm = mirroredMismatch(
      { type: 'substitution', pos: 2, seq: 'AGG' },
      10,
    )
    expect(mm).toMatchObject({ pos: 5, seq: 'CCT' })
  })

  it('leaves its input alone and undoes itself', () => {
    const edit: Mismatch = { type: 'substitution', pos: 4, seq: 'GT' }
    expect(mirroredMismatch(mirroredMismatch(edit, 20), 20)).toStrictEqual(edit)
    expect(edit).toStrictEqual({ type: 'substitution', pos: 4, seq: 'GT' })
  })
})
