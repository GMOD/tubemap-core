// The haplotypes' lanes: which tube is over which in each column, and each one's y
import { joinedLeft, joinedRight, orderLanes } from './laneOrder.ts'
import { isForwardIndex } from './strand.ts'

import type { Spacing } from './spacing.ts'
import type {
  LaneBlock,
  LayoutState,
  TopologyTrack,
  TubeSegment,
} from './state.ts'
import type { LayoutNode, Segment, Track } from './types.ts'

// The segments a track draws, in order: one per node visit, plus one per
// order slot it passes or turns around in without visiting a node. They carry
// no lanes or coordinates yet.
export function basicPath(state: LayoutState, track: Track): Segment[] {
  const path: Segment[] = []
  const pass = (order: number, isForward: boolean): void => {
    path.push({ order, isForward, node: null })
  }
  const visit = (order: number, isForward: boolean, node: number): void => {
    path.push({ order, isForward, node })
  }

  let currentNodeIndex = Math.abs(track.indexSequence[0]!)
  let currentNodeIsForward = isForwardIndex(track.indexSequence[0]!)
  let currentNode = state.nodes[currentNodeIndex]!
  visit(currentNode.order, currentNodeIsForward, currentNodeIndex)

  for (let i = 1; i < track.sequence.length; i += 1) {
    const previousNode = currentNode
    const previousNodeIsForward = currentNodeIsForward
    currentNodeIndex = Math.abs(track.indexSequence[i]!)
    currentNodeIsForward = isForwardIndex(track.indexSequence[i]!)
    currentNode = state.nodes[currentNodeIndex]!
    const { order } = currentNode

    if (order > previousNode.order) {
      if (!previousNodeIsForward) {
        pass(previousNode.order, true)
      }
      for (let j = previousNode.order + 1; j < order; j += 1) {
        pass(j, true)
      }
      if (!currentNodeIsForward) {
        pass(order, true)
      }
    } else if (order < previousNode.order) {
      if (previousNodeIsForward) {
        pass(previousNode.order, false)
      }
      for (let j = previousNode.order - 1; j > order; j -= 1) {
        pass(j, false)
      }
      if (currentNodeIsForward) {
        pass(order, false)
      }
    } else if (currentNodeIsForward === previousNodeIsForward) {
      pass(order, !currentNodeIsForward)
    }
    visit(order, currentNodeIsForward, currentNodeIndex)
  }
  return path
}

// The px between two blocks of a column, one over the other. Tubes passing in a
// gap lie edge to edge, but for two turns of one tube.
function spaceBetween(
  { nodeGap, tubeGap }: Spacing,
  above: LaneBlock,
  below: LaneBlock,
): number {
  if (below.node !== null) {
    return above.node === null ? tubeGap : nodeGap
  }
  const turns = above.tubes.at(-1)!.track === below.tubes[0]!.track
  return (above.node === null ? 0 : tubeGap) + (turns ? 10 : 0)
}

// How much more a tube counts where it passes nodes in two columns running, so
// that a skip over a large variant keeps one height
const PASSING = 2

// A shift a tube wants, and how much it counts: the tube's width, times PASSING
// where it goes on past nodes
interface Pull {
  by: number
  weight: number
}

// Blocks of a column that move together, and the shifts their tubes want, least
// first. `reference` is the one the reference wants.
interface Pool {
  blocks: LaneBlock[]
  pulls: Pull[]
  reference: number | undefined
  shift: number | undefined
}

// The shift that leaves the least of (px short of it) x weight over all of
// `pulls`, a weighted median of them. Of a range that costs the same it is the
// nearest to the reference's, or without one the furthest down, which leaves the
// upper of two equal alleles straight.
function cheapestShift(
  pulls: readonly Pull[],
  reference = Infinity,
): number | undefined {
  const total = pulls.reduce((sum, { weight }) => sum + weight, 0)
  // summed fractions of a px miss a half they should reach
  const rounding = total * 1e-9
  let below = 0
  let least: number | undefined
  let most = pulls.at(-1)?.by
  for (const { by, weight } of pulls) {
    below += weight
    if (least === undefined && 2 * below >= total - rounding) {
      least = by
    }
    if (2 * below > total + rounding) {
      most = by
      break
    }
  }
  return least === undefined || most === undefined
    ? undefined
    : Math.min(Math.max(reference, least), most)
}

function poolOf(
  blocks: LaneBlock[],
  pulls: Pull[],
  reference: number | undefined,
): Pool {
  const sorted = pulls.toSorted((a, b) => a.by - b.by)
  return {
    blocks,
    pulls: sorted,
    reference,
    shift: cheapestShift(sorted, reference),
  }
}

// Gives each tube of a column its y. The blocks are stacked as close as they
// go, then each moves to where its tubes are in the columns that `beside` joins
// them to. Blocks that would close up on each other for it move as one, by the
// shift that suits them all best, so a column opens only where its tubes leave
// room.
function placeColumn(
  state: LayoutState,
  column: readonly LaneBlock[],
  reference: Track | undefined,
  beside: readonly ((tube: TubeSegment) => Segment | undefined)[],
): void {
  let y = 20
  const pools: Pool[] = []
  column.forEach((block, i) => {
    if (i > 0) {
      y += spaceBetween(state.config.spacing, column[i - 1]!, block)
    }
    const top = y
    const pulls: Pull[] = []
    let referencePull: number | undefined
    for (const tube of block.tubes) {
      const { track, segment } = tube
      segment.y = y
      for (const joinedTo of beside) {
        const joined = joinedTo(tube)
        if (joined !== undefined) {
          const by = joined.y! - y
          const passing =
            beside.length > 1 && segment.node === null && joined.node === null
          pulls.push({ by, weight: track.width * (passing ? PASSING : 1) })
          if (track === reference) {
            referencePull ??= by
          }
        }
      }
      y += track.width
    }
    if (block.node !== null) {
      const node = state.nodes[block.node]!
      node.y = top
      node.contentHeight = y - top
    }

    let pool = poolOf([block], pulls, referencePull)
    for (
      let above = pools.at(-1);
      above !== undefined &&
      (above.shift === undefined ||
        pool.shift === undefined ||
        above.shift > pool.shift);
      above = pools.at(-1)
    ) {
      pools.pop()
      pool = poolOf(
        above.blocks.concat(pool.blocks),
        above.pulls.concat(pool.pulls),
        above.reference ?? pool.reference,
      )
    }
    pools.push(pool)
  })

  for (const { blocks, shift = 0 } of pools) {
    for (const { node, tubes } of blocks) {
      if (node !== null) {
        state.nodes[node]!.y += shift
      }
      for (const { segment } of tubes) {
        segment.y! += shift
      }
    }
  }
}

// Gives every haplotype a lane and a y in each column it visits or passes
export function generateLaneAssignment(state: LayoutState): void {
  state.columns = Array.from({ length: state.maxOrder + 1 }, () => [])
  const byNode = new Map<number, LaneBlock>()
  for (const track of state.tracks) {
    track.path = basicPath(state, track)
    track.path.forEach((segment, at) => {
      const { node, order } = segment
      const tube: TubeSegment = { track, segment, at }
      const block = node === null ? undefined : byNode.get(node)
      if (block !== undefined) {
        block.tubes.push(tube)
      } else {
        const opened: LaneBlock = { node, tubes: [tube] }
        state.columns[order]!.push(opened)
        if (node !== null) {
          byNode.set(node, opened)
        }
      }
    })
  }
  orderLanes(state)
  for (const column of state.columns) {
    placeColumn(state, column, state.tracks[0], [joinedLeft])
  }
  // A column followed the one before it alone, so each moves to suit both, once
  // on the way back and once more on the way out
  for (const columns of [state.columns.toReversed(), state.columns]) {
    for (const column of columns) {
      placeColumn(state, column, state.tracks[0], [joinedLeft, joinedRight])
    }
  }
}

// Budge down all nodes and out-of-node tracks below this node by this amount
export function budgeBelow(
  state: LayoutState,
  node: LayoutNode,
  adjustBy: number,
): void {
  const { order, y } = node
  for (const { node: index, tubes } of state.columns[order] ?? []) {
    const other = index === null ? undefined : state.nodes[index]!
    if (other !== undefined && other !== node && other.y > y) {
      other.y += adjustBy
      for (const { segment } of tubes) {
        segment.y! += adjustBy
      }
    } else if (other === undefined) {
      for (const { segment } of tubes) {
        if (segment.y! >= y) {
          segment.y! += adjustBy
        }
      }
    }
  }
  for (const index of state.nodesPerOrder[order]!) {
    const other = state.nodes[index]!
    if (other !== node && other.y > y) {
      other.y += adjustBy
    }
  }
}

const NARROW_WIDTH = 4

function logTubeWidth(track: TopologyTrack, invalid: number) {
  return track.count !== undefined
    ? Math.round((Math.log(Math.max(track.count, 1)) + 1) * NARROW_WIDTH)
    : invalid
}

export function calculateTrackWidth(
  state: LayoutState,
  topologyTracks: readonly TopologyTrack[],
  bandedReference: Track | undefined,
): void {
  const sizing = state.config.tubeWidth
  if (sizing.by === 'log') {
    const placeholders = topologyTracks.every(
      track => logTubeWidth(track, sizing.invalid) === NARROW_WIDTH,
    )
    for (const track of state.tracks) {
      // the bands draw a banded reference's count
      track.width =
        track === bandedReference || (placeholders && track.count !== undefined)
          ? sizing.invalid
          : logTubeWidth(track, sizing.invalid)
    }
  } else {
    for (const track of state.tracks) {
      const haplotypes =
        track === bandedReference
          ? 1
          : Math.max(1, Math.round(track.count ?? 1))
      track.width =
        sizing.by === 'value' ? sizing.px : haplotypes * sizing.pxPerHaplotype
    }
  }
}
