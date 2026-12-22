import { describe, expect, it } from 'vitest'

import { layoutTubeMap } from '../src/layout.ts'

import type { InputNode, InputTrack } from '../src/types.ts'

const backbone = Array.from({ length: 10 }, (_, i) => `r${i}`)
const nodes: InputNode[] = ['r4a', 'r4b', 'r4c', ...backbone].map(name => ({
  name,
  sequenceLength: 10,
}))
const reference: InputTrack = {
  id: 0,
  name: 'ref',
  sourceTrackID: 0,
  sequence: backbone,
}
// A read from the last base of one node to the first of another
const skip = (id: number, steps: string, sourceTrackID = 1): InputTrack => ({
  id,
  sourceTrackID,
  sequence: steps.split(' '),
  firstNodeOffset: 10,
  finalNodeCoverLength: 0,
})
// three alleles stacked under r4, which make its column the deepest
const alleles = ['a', 'b', 'c'].map((name, i) =>
  skip(100 + i, `r3 r4${name} r5`),
)

const second: InputTrack = { ...reference, id: 1, name: 'other' }

function lanes(reads: InputTrack[], haplotypes: InputTrack[]) {
  const layout = layoutTubeMap(nodes, haplotypes, reads)!
  return (id: number) => [
    ...new Set(
      layout.reads
        .find(read => read.id === id)!
        .path.flatMap(({ node, y }) => (node === null ? [y!] : [])),
    ),
  ]
}

describe.each([
  { where: 'over a lone reference', haplotypes: [reference], down: -1 },
  { where: 'under two haplotypes', haplotypes: [reference, second], down: 1 },
])('the lanes that pass columns $where', ({ haplotypes, down }) => {
  // how far out from the nodes the skip lies
  const out = (y: number | undefined) => down * y!

  it('passes a deep column and the shallow ones beside it at one height', () => {
    expect(lanes([...alleles, skip(11, 'r1 r8')], haplotypes)(11)).toHaveLength(
      1,
    )
  })

  it('puts a skip inside a longer one, whichever comes first', () => {
    for (const reads of [
      [skip(11, 'r1 r8'), skip(12, 'r3 r6')],
      [skip(12, 'r3 r6'), skip(11, 'r1 r8')],
    ]) {
      const laneOf = lanes(reads, haplotypes)
      expect(out(laneOf(12)[0])).toBeLessThan(out(laneOf(11)[0]))
    }
  })

  it('takes a height again once it is free', () => {
    const laneOf = lanes(
      [
        skip(11, 'r0 r3'),
        skip(12, 'r1 r5'),
        skip(13, 'r3 r7'),
        skip(14, 'r5 r9'),
      ],
      haplotypes,
    )
    const heights = [11, 12, 13, 14].map(id => laneOf(id)[0])
    expect(new Set(heights).size).toBe(2)
  })

  it('keeps the skips of one source further out than those of the source before', () => {
    const laneOf = lanes(
      [skip(11, 'r1 r8', 1), skip(12, 'r3 r5', 2)],
      haplotypes,
    )
    expect(out(laneOf(11)[0])).toBeLessThan(out(laneOf(12)[0]))
  })
})

describe('what is drawn over a lone reference', () => {
  const layout = layoutTubeMap(
    nodes,
    [reference],
    [
      ...alleles,
      skip(11, 'r1 r8'),
      // a read that lies on the nodes it joins, and one that turns back
      { ...skip(12, 'r1 r3'), firstNodeOffset: 2, finalNodeCoverLength: 8 },
      skip(13, 'r7 -r5'),
    ],
  )!
  const line = layout.tracks.find(({ id }) => id === 0)!.path[0]!.y!
  const over = layout.reads
    .filter(({ path }) => path.every(({ y }) => y! < line))
    .map(({ id }) => id)

  it('is what skips along it, and not alleles, reads or turns', () => {
    expect(over).toEqual([11])
  })

  // the loop puts b's second visit and c over d, which a skip to d would raise
  // into c
  it('is nothing that ends under more of a reference that loops', () => {
    const looping = layoutTubeMap(
      ['a', 'b', 'c', 'd'].map(name => ({ name, sequenceLength: 10 })),
      [
        { ...reference, sequence: ['a', 'b', 'c', 'b', 'd'] },
        { ...second, sequence: ['a', 'd'], count: 9 },
      ],
      [],
      { tubes: { stat: 'band' } },
    )!
    const byColumn = Map.groupBy(
      looping.nodes.flatMap(n => [n]),
      ({ order }) => order,
    )
    for (const column of byColumn.values()) {
      column
        .toSorted((a, b) => a.y - b.y)
        .forEach((node, i, sorted) => {
          const above = sorted[i - 1]
          expect(node.y).toBeGreaterThanOrEqual(
            above === undefined ? -Infinity : above.y + above.contentHeight,
          )
        })
    }
  })

  it('lies clear of the nodes it passes and inside those it joins', () => {
    const { path, width } = layout.reads.find(({ id }) => id === 11)!
    const nodeAt = (name: string) => layout.nodes[layout.nodeMap.get(name)!]!
    const bottom = path[1]!.y! + width
    for (const name of backbone.slice(2, 8)) {
      expect(bottom).toBeLessThan(nodeAt(name).y)
    }
    expect(path[0]!.y).toBeGreaterThanOrEqual(nodeAt('r1').y)
    expect(path.at(-1)!.y).toBeGreaterThanOrEqual(nodeAt('r8').y)
  })
})
