// Which haplotype tube is over which in each column. A node's tubes stay
// together, so a column is a stack of blocks: the tubes of one node, or one tube
// passing or turning in a gap. Columns are ordered by barycenter sweeps, as
// layered graph drawing orders its layers.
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

function sortBy<T>(items: readonly T[], key: (item: T) => number): T[] {
  return items
    .map(item => ({ item, key: key(item) }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item)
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
  const weight = ({ track }: TubeSegment) => track.width || 1
  const sum = (tubes: readonly TubeSegment[], of: (t: TubeSegment) => number) =>
    tubes.reduce((total, tube) => total + of(tube), 0)
  const ordered = sortBy(
    column,
    ({ tubes }) => sum(tubes, t => lane(t) * weight(t)) / sum(tubes, weight),
  ).map(({ node, tubes }) => ({ node, tubes: sortBy(tubes, lane) }))
  numberLanes(ordered)
  return ordered
}

// How much tubes cross between the columns: for each pair that swaps over in one
// gap, the px² they cross in, their widths multiplied
function crossedArea(columns: readonly (readonly LaneBlock[])[]): number {
  let area = 0
  for (const column of columns) {
    const steps = column.flatMap(({ tubes }) =>
      tubes.flatMap(({ left, track }) =>
        left === undefined ? [] : [{ from: left.lane!, width: track.width }],
      ),
    )
    // a Fenwick tree of the widths met so far, by the lane each came from
    const widths = new Float64Array(
      steps.reduce((most, { from }) => Math.max(most, from), 0) + 2,
    )
    let met = 0
    for (const { from, width } of steps) {
      let above = 0
      for (let i = from + 1; i > 0; i -= i & -i) {
        above += widths[i]!
      }
      area += width * (met - above)
      met += width
      for (let i = from + 1; i < widths.length; i += i & -i) {
        widths[i]! += width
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
      if (area < best.area) {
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
