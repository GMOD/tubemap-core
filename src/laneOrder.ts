// Which haplotype tube is over which in each column. A node's tubes stay
// together, so a column is a stack of blocks: the tubes of one node, or one tube
// passing or turning in a gap. Columns are ordered by barycenter sweeps, as
// layered graph drawing orders its layers. Tubes that turn around beside a
// column are nested there, so that their turns ring each other.
//
// The sweeps run over every segment several times, so they work on arrays of
// numbers: a tube is its place in state.columns, read column after column, and
// so is a block.
import { maxOf } from './minMax.ts'

import type { LaneBlock, LayoutState, TubeSegment } from './state.ts'
import type { Segment, Track } from './types.ts'

type Side = 'left' | 'right'

const ROUNDS = 4

// Shares of a lane, and of an area, that sums of fractional widths round by
const ROUNDING = 1e-9

// How the tubes go on from their columns to one side
interface Beside {
  // the tube each follows in the next column: the next on its path, or past the
  // turns it takes first, its nearest visit there. -1 where there is none.
  next: Int32Array
  // how many turns that is past, 0 for a tube that goes straight on
  turns: Int32Array
  // the tube of its own column that it turns around to, or -1
  partner: Int32Array
  // the tubes of each column that turn
  turning: number[][]
}

const stepTo = (side: Side) => (side === 'left' ? -1 : 1)

// The segment before or after one on its path that it meets on one side, which
// is in the next column, or in its own where the tube turns around
function beside(path: readonly Segment[], at: number, side: Side) {
  return path[at + (path[at]!.isForward ? 1 : -1) * stepTo(side)]
}

// The segment in the column to the left that a step of the path, which is
// drawn, joins this one to
export function joinedLeft(tube: TubeSegment): Segment | undefined {
  const near = beside(tube.track.path, tube.at, 'left')
  return near?.order === tube.segment.order - 1 ? near : undefined
}

// And the one in the column to the right
export function joinedRight(tube: TubeSegment): Segment | undefined {
  const near = beside(tube.track.path, tube.at, 'right')
  return near?.order === tube.segment.order + 1 ? near : undefined
}

// How the tubes go on to one side, `lane` numbering them
function besideTubes(
  tracks: readonly Track[],
  columns: readonly (readonly TubeSegment[])[],
  side: Side,
): Beside {
  const tubes = columns.flat()
  const step = stepTo(side)
  const next = new Int32Array(tubes.length).fill(-1)
  const turns = new Int32Array(tubes.length)
  const partner = new Int32Array(tubes.length).fill(-1)
  for (const { path } of tracks) {
    // the path's last visit to each column so far, on the way from that side
    const visits = new Map<number, { tube: number; turned: number }>()
    let turned = 0
    const start = side === 'left' ? 0 : path.length - 1
    for (let at = start; path[at] !== undefined; at -= step) {
      const { order, lane } = path[at]!
      const tube = lane!
      turned += path[at + step]?.order === order ? 1 : 0
      const near = beside(path, at, side)
      const visit = visits.get(order + step)
      if (near?.order === order + step) {
        next[tube] = near.lane!
      } else {
        next[tube] = visit?.tube ?? -1
        turns[tube] = visit === undefined ? 0 : turned - visit.turned
        partner[tube] = near?.lane ?? -1
      }
      visits.set(order, { tube, turned })
    }
  }
  const turning = columns.map(column =>
    column.flatMap(({ segment: { lane } }) =>
      partner[lane!] === -1 ? [] : [lane!],
    ),
  )
  return { next, turns, partner, turning }
}

// Sums of numbers by place, each adding to every sum from its place on
class RunningSums {
  readonly #sums: Float64Array
  constructor(size: number) {
    this.#sums = new Float64Array(size + 1)
  }
  clear(): void {
    this.#sums.fill(0)
  }
  add(place: number, amount: number): void {
    for (let i = place + 1; i < this.#sums.length; i += i & -i) {
      this.#sums[i]! += amount
    }
  }
  // of the places before this one
  before(place: number): number {
    let sum = 0
    for (let i = place; i > 0; i -= i & -i) {
      sum += this.#sums[i]!
    }
    return sum
  }
}

// Orders every column by the one to its left, tubes that start there in the
// order they were given, then sweeps back and forth while tubes cross less for
// it. The sweep from the right is what gives the first column, and tubes that
// start later, an order that suits where they go.
export function orderLanes(state: LayoutState): void {
  const blocks = state.columns.flat()
  const inColumn = state.columns.map(column => column.flatMap(b => b.tubes))
  const tubes = inColumn.flat()
  tubes.forEach(({ segment }, tube) => {
    segment.lane = tube
  })
  const sides = {
    left: besideTubes(state.tracks, inColumn, 'left'),
    right: besideTubes(state.tracks, inColumn, 'right'),
  }
  const width = Float64Array.from(tubes, ({ track }) => track.width)
  const blockOf = Int32Array.from(
    blocks.flatMap((block, i) => block.tubes.map(() => i)),
  )
  const starts = [0]
  for (const column of inColumn) {
    starts.push(starts.at(-1)! + column.length)
  }
  const mostLanes = maxOf(inColumn.map(column => column.length))

  // The tubes of every column top to bottom, and each one's lane there
  const order = Int32Array.from(tubes, (_, tube) => tube)
  const lane = new Int32Array(tubes.length)
  const stackOf = (column: number) =>
    order.subarray(starts[column], starts[column + 1])

  // What a column is ordered by: a tube's key among those of its block, and a
  // block's mean key, then its nudge
  const key = new Int32Array(tubes.length)
  const mean = new Float64Array(blocks.length)
  const nudge = new Int32Array(blocks.length)

  // The blocks of a column in the order they have, once each tube has its key.
  // A block's mean is of its tubes that go straight on, or of all where none do,
  // a wide tube counting for more.
  const sum = new Float64Array(blocks.length)
  const weight = new Float64Array(blocks.length)
  const straight = new Uint8Array(blocks.length)
  const meanBlocks = (
    stack: Int32Array,
    { turns, partner }: Beside,
    nest: boolean,
  ) => {
    const stacked: number[] = []
    for (const tube of stack) {
      const block = blockOf[tube]!
      const first = block !== stacked.at(-1)
      const goesOn = !nest || partner[tube] === -1 || turns[tube] === 0
      if (first) {
        stacked.push(block)
      }
      if (first || (goesOn && straight[block] === 0)) {
        sum[block] = 0
        weight[block] = 0
        straight[block] = goesOn ? 1 : 0
      }
      if (goesOn || straight[block] === 0) {
        const by = width[tube]! || 1
        sum[block]! += key[tube]! * by
        weight[block]! += by
      }
    }
    for (const block of stacked) {
      mean[block] = Math.round(sum[block]! / weight[block]! / ROUNDING)
      nudge[block] = 0
    }
    return stacked
  }

  // Nests the tubes that turn beside a column. Each goes to the edge of its node
  // nearer the lane it comes from, and the gap it turns into lies right past
  // that edge. Every turn on the way reverses their order, so that of two tubes
  // that turn together one rings the other.
  const nestTurns = (
    { turns, partner }: Beside,
    turning: readonly number[],
    mostKey: number,
  ) => {
    turning
      .filter(tube => turns[tube]! > 0)
      .map(tube => {
        const taken = turns[tube]!
        const block = blockOf[tube]!
        const inGap = blocks[block]!.node === null
        const node = inGap ? blockOf[partner[tube]!]! : block
        const edge = key[tube]! / ROUNDING >= mean[node]! ? 1 : -1
        return {
          tube,
          node,
          inGap,
          edge,
          outward: edge * (inGap ? -taken : taken),
          nested: taken % 2 === 1 ? -key[tube]! : key[tube]!,
        }
      })
      .sort(
        (a, b) =>
          a.edge - b.edge || a.outward - b.outward || a.nested - b.nested,
      )
      .forEach(({ tube, node, inGap, edge }, i, { length }) => {
        const place = edge === -1 ? i - length : i + 1
        if (inGap) {
          mean[blockOf[tube]!] = mean[node]!
          nudge[blockOf[tube]!] = place
        } else {
          key[tube] = edge === -1 ? place : mostKey + place
        }
      })
  }

  // Orders a column by the lanes of the column on one side. `lone` is the key of
  // a tube that is not in that column. The keys are whole and few, so tubes sort
  // by counting how many come before each.
  const counts = new Int32Array(
    2 * mostLanes + Math.max(mostLanes, state.tracks.length) + 1,
  )
  const sorted = new Int32Array(mostLanes)
  const place = new Int32Array(blocks.length)
  const orderColumn = (
    column: number,
    side: Side,
    nest: boolean,
    lone: Int32Array,
  ) => {
    const { next } = sides[side]
    const stack = stackOf(column)
    const turning = nest ? sides[side].turning[column]! : []
    let mostKey = 0
    for (const tube of stack) {
      const follows = next[tube]!
      key[tube] = follows === -1 ? lone[tube]! : lane[follows]!
      mostKey = Math.max(mostKey, key[tube])
    }
    const stacked = meanBlocks(stack, sides[side], nest)
    if (turning.length > 0) {
      nestTurns(sides[side], turning, mostKey)
    }

    // nesting gives keys from -turning.length to mostKey + turning.length
    const size = mostKey + 2 * turning.length + 2
    counts.fill(0, 0, size)
    for (const tube of stack) {
      counts[key[tube]! + turning.length + 1]! += 1
    }
    for (let i = 1; i < size; i += 1) {
      counts[i]! += counts[i - 1]!
    }
    for (const tube of stack) {
      sorted[counts[key[tube]! + turning.length]!++] = tube
    }

    let top = 0
    for (const block of stacked.sort(
      (a, b) => mean[a]! - mean[b]! || nudge[a]! - nudge[b]!,
    )) {
      place[block] = top
      top += blocks[block]!.tubes.length
    }
    for (let i = 0; i < stack.length; i += 1) {
      const tube = sorted[i]!
      const at = place[blockOf[tube]!]!++
      lane[tube] = at
      stack[at] = tube
    }
  }

  // The px² that tubes cross in between a column and the one to its left, their
  // widths multiplied for each pair that swaps over
  const widths = new RunningSums(mostLanes)
  const crossedBetween = (column: number) => {
    const { next, turns, partner } = sides.left
    let area = 0
    let met = 0
    widths.clear()
    for (const tube of stackOf(column)) {
      const from = next[tube]!
      if (from !== -1 && partner[tube] === -1 && turns[tube] === 0) {
        area += width[tube]! * (met - widths.before(lane[from]! + 1))
        widths.add(lane[from]!, width[tube]!)
        met += width[tube]!
      }
    }
    return area
  }

  // The px² that a column's turns on one side cross others in: tubes that go on
  // past them, and turns that they overlap and do not ring
  const over = new Float64Array(mostLanes)
  const crossedByTurns = (column: number, side: Side) => {
    const { next, turns, partner, turning } = sides[side]
    let area = 0
    if (turning[column]!.length > 0) {
      let past = 0
      let open = 0
      widths.clear()
      for (const tube of stackOf(column)) {
        const end = partner[tube]!
        if (end === -1) {
          past += next[tube] !== -1 && turns[tube] === 0 ? width[tube]! : 0
        } else if (lane[end]! > lane[tube]!) {
          over[lane[tube]!] = past
          widths.add(lane[tube]!, width[tube]!)
          open += width[tube]!
        } else {
          const top = lane[end]!
          widths.add(top, -width[tube]!)
          open -= width[tube]!
          area +=
            width[tube]! * (past - over[top]! + open - widths.before(top + 1))
        }
      }
    }
    return area
  }

  // Half where a tube turns across another, as a crossing at a right angle is
  // easy to follow
  const crossedArea = () =>
    state.columns.reduce(
      (area, _, column) =>
        area +
        crossedBetween(column) +
        (crossedByTurns(column, 'left') + crossedByTurns(column, 'right')) / 2,
      0,
    )

  const given = new Map(state.tracks.map((track, i) => [track, i]))
  const input = Int32Array.from(tubes, ({ track }) => given.get(track)!)
  let best = { order: order.slice(), area: Infinity }
  // Sweeps from one side, and says whether tubes now cross less than in the best
  // order, by more than rounding
  const sweep = (side: Side, nest: boolean, lone = lane) => {
    for (let i = 0; i < inColumn.length; i += 1) {
      const column = side === 'left' ? i : inColumn.length - 1 - i
      orderColumn(column, side, nest, lone)
    }
    const area = crossedArea()
    const better = area < best.area - ROUNDING * (Math.min(best.area, area) + 1)
    if (better) {
      best = { order: order.slice(), area }
    }
    return better
  }
  // Nesting the turns can cost more crossings elsewhere than it saves, so tubes
  // that turn are also ordered as any other is
  const turns = [...sides.left.turning, ...sides.right.turning].some(
    turning => turning.length > 0,
  )
  for (const nest of turns ? [true, false] : [false]) {
    order.set(Int32Array.from(tubes, (_, tube) => tube))
    sweep('left', nest, input)
    for (let round = 0; round < ROUNDS; round += 1) {
      if (best.area <= ROUNDING) {
        break
      }
      const fromRight = sweep('right', nest)
      const fromLeft = sweep('left', nest)
      if (!fromRight && !fromLeft) {
        break
      }
    }
  }

  state.columns = state.columns.map((_, column) => {
    const stacked: LaneBlock[] = []
    best.order
      .subarray(starts[column], starts[column + 1])
      .forEach((tube, i) => {
        const { node } = blocks[blockOf[tube]!]!
        tubes[tube]!.segment.lane = i
        if (i > 0 && node !== null && stacked.at(-1)!.node === node) {
          stacked.at(-1)!.tubes.push(tubes[tube]!)
        } else {
          stacked.push({ node, tubes: [tubes[tube]!] })
        }
      })
    return stacked
  })
}
