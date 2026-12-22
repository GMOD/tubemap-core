// Which haplotype tube is over which in each column. A node's tubes stay
// together, so a column is a stack of blocks: the tubes of one node, or one tube
// passing or turning in a gap. Columns are ordered by barycenter sweeps, as
// layered graph drawing orders its layers.
import { maxOf } from './minMax.ts'

import type { LaneBlock, LayoutState, TubeSegment } from './state.ts'
import type { Segment } from './types.ts'

type Side = 'left' | 'right'

const ROUNDS = 4

// The segment a tube comes from, or goes to, in the column on one side: its
// neighbour on the path either way round, else its nearest visit to that column
// further along the path on that side
export function segmentBeside(
  path: readonly Segment[],
  at: number,
  side: Side,
): Segment | undefined {
  const step = side === 'left' ? -1 : 1
  const order = path[at]!.order + step
  for (const near of [path[at + step], path[at - step]]) {
    if (near?.order === order) {
      return near
    }
  }
  let i = at + step
  while (path[i] !== undefined && path[i]!.order !== order) {
    i += step
  }
  return path[i]
}

function numberLanes(column: readonly LaneBlock[]) {
  let lane = 0
  for (const { tubes } of column) {
    for (const { segment } of tubes) {
      segment.lane = lane
      lane += 1
    }
  }
}

// Orders a column by the lanes of the column on one side: each block by the
// mean lane its tubes have there, a wide tube counting for more, and each tube
// of a block by its own. `lone` ranks a tube that is not in that column.
function orderColumn(
  column: readonly LaneBlock[],
  side: Side,
  lone: (tube: TubeSegment) => number,
): LaneBlock[] {
  const lane = (tube: TubeSegment) => tube[side]?.lane ?? lone(tube)
  const ordered = column
    .map(({ node, tubes }) => {
      let lanes = 0
      let weights = 0
      for (const tube of tubes) {
        const weight = tube.track.width || 1
        lanes += lane(tube) * weight
        weights += weight
      }
      return {
        // to a billionth of a lane, as sums of fractional widths round apart
        // means that are the same
        mean: Math.round((lanes / weights) * 1e9),
        block: { node, tubes: tubes.toSorted((a, b) => lane(a) - lane(b)) },
      }
    })
    .sort((a, b) => a.mean - b.mean)
    .map(({ block }) => block)
  numberLanes(ordered)
  return ordered
}

// The px² a column's turns cross other tubes in: for each, its width by those of
// the tubes between its two ends
function turnedArea(column: readonly LaneBlock[]): number {
  const turning = column.flatMap(({ tubes }) =>
    tubes.filter(({ turned }) => turned !== undefined),
  )
  if (turning.length === 0) {
    return 0
  }
  // the px of tubes over each lane
  const over = [0]
  for (const { tubes } of column) {
    for (const { track } of tubes) {
      over.push(over.at(-1)! + track.width)
    }
  }
  let area = 0
  for (const { segment, turned, track } of turning) {
    const upper = Math.min(segment.lane!, turned!.lane!)
    const lower = Math.max(segment.lane!, turned!.lane!)
    area += track.width * (over[lower]! - over[upper + 1]!)
  }
  return area
}

// How much tubes cross: for each pair that swaps over in the gap between two
// columns, the px² they cross in, their widths multiplied, and half of it where
// a tube turns across another, as a crossing at a right angle is easy to follow
function crossedArea(columns: readonly (readonly LaneBlock[])[]): number {
  const lanes = maxOf(
    columns.map(column =>
      column.reduce((sum, { tubes }) => sum + tubes.length, 0),
    ),
  )
  // a Fenwick tree of the widths met so far in a column, by the lane each came
  // from, the last lane first
  const widths = new Float64Array(lanes + 1)
  let area = 0
  for (const column of columns) {
    area += turnedArea(column) / 2
    widths.fill(0)
    for (const { tubes } of column) {
      for (const { joined, track } of tubes) {
        if (joined !== undefined) {
          const place = lanes - joined.lane!
          let crossed = 0
          for (let i = place - 1; i > 0; i -= i & -i) {
            crossed += widths[i]!
          }
          area += track.width * crossed
          for (let i = place; i <= lanes; i += i & -i) {
            widths[i]! += track.width
          }
        }
      }
    }
  }
  return area
}

// Orders every column by the one to its left, tubes that start there in the
// order they were given, then sweeps back and forth while tubes cross less for
// it. The sweep from the right is what gives the first column, and tubes that
// start later, an order that suits where they go.
export function orderLanes(state: LayoutState): void {
  const input = new Map(state.tracks.map((track, i) => [track, i]))
  const ownLane = ({ segment }: TubeSegment) => segment.lane!
  let columns = state.columns.map(column =>
    orderColumn(column, 'left', ({ track }) => input.get(track)!),
  )
  let best = { columns, area: crossedArea(columns) }
  for (let round = 0; round < ROUNDS && best.area > 0; round += 1) {
    const before = best.area
    for (const side of ['right', 'left'] as const) {
      const sweep = side === 'left' ? columns : columns.toReversed()
      const swept = sweep.map(column => orderColumn(column, side, ownLane))
      columns = side === 'left' ? swept : swept.toReversed()
      const area = crossedArea(columns)
      // less by more than the rounding of a sum of fractional widths
      if (area < best.area * (1 - 1e-9)) {
        best = { columns, area }
      }
    }
    if (best.area === before) {
      break
    }
  }
  best.columns.forEach(numberLanes)
  state.columns = best.columns
}
