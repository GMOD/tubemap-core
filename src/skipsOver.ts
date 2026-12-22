// The bands and links that skip along a lone reference. They are drawn over it,
// so that they keep clear of the alleles and reads that hang under it.
import { compareRanks, placePassingLanes } from './passingLanes.ts'
import { PASSING_GAP } from './spacing.ts'

import type { LayoutState } from './state.ts'
import type { Segment, Track } from './types.ts'

const endsOf = ({ path }: Track): [Segment, Segment] => [path[0]!, path.at(-1)!]

// The reads that run forward from the last base of one reference node to the
// first of another, past a column or more and no other node. None where other
// haplotypes are drawn, which lie on both sides of the reference, or where the
// reference loops and has more of itself over either node.
export function skipsAlongReference({
  tracks,
  reads,
  nodes,
}: LayoutState): Track[] {
  const onReference = new Set(
    tracks.length === 1 ? tracks[0]!.path.map(({ node }) => node) : [],
  )
  const tops = new Map<number, number>()
  const placed = [
    ...nodes.filter(({ order }) => order >= 0),
    ...tracks.flatMap(({ path }) => path),
  ]
  for (const { order, y } of placed) {
    tops.set(order, Math.min(tops.get(order) ?? Infinity, y!))
  }
  const isTop = ({ node, order }: Segment) =>
    onReference.has(node) && nodes[node!]!.y <= tops.get(order)!
  return reads.filter(read => {
    const [first, last] = endsOf(read)
    const passed = read.path.slice(1, -1)
    return (
      passed.length > 0 &&
      passed.every(({ node }) => node === null) &&
      read.path.every(({ isForward }) => isForward) &&
      isTop(first) &&
      isTop(last) &&
      (read.firstNodeOffset ?? 0) >= nodes[first.node!]!.sequenceLength &&
      (read.finalNodeCoverLength ?? 0) === 0
    )
  })
}

// Stacks the skips up from the tops of the nodes they join, the shortest
// innermost, and passes them over the columns between as placePassingLanes
// passes others under. Until the end y counts upward.
export function placeSkipsOver(
  state: LayoutState,
  skips: readonly Track[],
): void {
  const raised = new Map<number, number>()
  for (const [end, other] of [
    [0, 1],
    [1, 0],
  ] as const) {
    const tops = new Map<number, number>()
    const reach = (read: Track) =>
      Math.abs(endsOf(read)[other].order - endsOf(read)[end].order)
    for (const read of skips.toSorted((a, b) =>
      compareRanks([a.sourceTrackID, reach(a)], [b.sourceTrackID, reach(b)]),
    )) {
      const segment = endsOf(read)[end]
      const node = segment.node!
      segment.y = tops.get(node) ?? -state.nodes[node]!.y
      const top = segment.y + read.width
      tops.set(node, top)
      raised.set(node, Math.max(raised.get(node) ?? top, top))
    }
  }
  for (const [index, top] of raised) {
    const node = state.nodes[index]!
    node.contentHeight += node.y + top
    node.y = -top
  }

  const tops = new Array<number>(state.maxOrder + 1).fill(-Infinity)
  const cover = (order: number, top: number) => {
    tops[order] = Math.max(tops[order]!, top)
  }
  state.nodes.forEach(({ order, y }) => {
    if (order >= 0) {
      cover(order, PASSING_GAP - y)
    }
  })
  for (const { order, y } of state.tracks.flatMap(({ path }) => path)) {
    cover(order, -y!)
  }
  placePassingLanes(skips, tops)
  for (const { path, width } of skips) {
    for (const segment of path) {
      segment.y = -segment.y! - width
    }
  }
}
