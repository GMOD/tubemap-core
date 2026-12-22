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

function lanes(reads: InputTrack[]) {
  const layout = layoutTubeMap(nodes, [reference], reads)!
  return (id: number) => [
    ...new Set(
      layout.reads
        .find(read => read.id === id)!
        .path.flatMap(({ node, y }) => (node === null ? [y!] : [])),
    ),
  ]
}

describe('the lanes that pass columns under their nodes', () => {
  it('passes a deep column and the shallow ones beside it at one height', () => {
    expect(lanes([...alleles, skip(1, 'r1 r8')])(1)).toHaveLength(1)
  })

  it('puts a skip inside a longer one above it, whichever comes first', () => {
    for (const reads of [
      [skip(1, 'r1 r8'), skip(2, 'r3 r6')],
      [skip(2, 'r3 r6'), skip(1, 'r1 r8')],
    ]) {
      const laneOf = lanes(reads)
      expect(laneOf(2)[0]).toBeLessThan(laneOf(1)[0]!)
    }
  })

  it('takes a height again once it is free', () => {
    const laneOf = lanes([
      skip(1, 'r0 r3'),
      skip(2, 'r1 r5'),
      skip(3, 'r3 r7'),
      skip(4, 'r5 r9'),
    ])
    const heights = [1, 2, 3, 4].map(id => laneOf(id)[0])
    expect(new Set(heights).size).toBe(2)
  })

  it('keeps the skips of one source under those of the source before', () => {
    const laneOf = lanes([skip(1, 'r1 r8', 1), skip(2, 'r3 r5', 2)])
    expect(laneOf(1)[0]).toBeLessThan(laneOf(2)[0]!)
  })
})
