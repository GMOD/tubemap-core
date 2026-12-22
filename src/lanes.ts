// The haplotypes' lanes: which tube is over which in each column, and each one's y
import { isForwardIndex } from './strand.ts'

import type {
  LayoutState,
  NodeAssignment,
  SegmentAssignment,
  TopologyTrack,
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

// Gather each order slot's segments, those visiting one node together, then
// sweep left to right giving every segment a lane
export function generateLaneAssignment(state: LayoutState): void {
  state.assignments = Array.from({ length: state.maxOrder + 1 }, () => [])
  const byNode = new Map<number, NodeAssignment>()
  state.tracks.forEach((track, trackID) => {
    track.path = basicPath(state, track)
    track.path.forEach(({ order, node }, segmentID) => {
      const segment: SegmentAssignment = { trackID, segmentID }
      const existing = node === null ? undefined : byNode.get(node)
      if (existing === undefined) {
        const assignment: NodeAssignment = { node, tracks: [segment] }
        state.assignments[order]!.push(assignment)
        if (node !== null) {
          byNode.set(node, assignment)
        }
      } else {
        existing.tracks.push(segment)
      }
    })
  })

  for (let i = 0; i <= state.maxOrder; i += 1) {
    generateSingleLaneAssignment(state, state.assignments[i]!, i)
  }
}

// looks at assignment and sets idealY and idealLane by looking at where the tracks come from
function getIdealLanesAndCoords(
  state: LayoutState,
  assignment: NodeAssignment[],
  order: number,
): void {
  assignment.forEach(node => {
    let laneSum = 0
    node.tracks.forEach(track => {
      const from = segmentToTheLeft(
        state.tracks[track.trackID]!.path,
        track.segmentID,
        order - 1,
      )
      track.idealLane = from === undefined ? track.trackID : from.lane
      track.idealY = from === undefined ? null : from.y
      laneSum += track.idealLane!
    })
    node.idealLane = laneSum / node.tracks.length
  })
}

// The segment a track's lane follows in from order slot `leftOrder`: its
// neighbor on either side there, else its last earlier visit to it
function segmentToTheLeft(
  path: readonly Segment[],
  segmentID: number,
  leftOrder: number,
): Segment | undefined {
  if (segmentID === 0) {
    return undefined
  }
  if (path[segmentID - 1]!.order === leftOrder) {
    return path[segmentID - 1]
  }
  if (path[segmentID + 1]?.order === leftOrder) {
    return path[segmentID + 1]
  }
  return path.slice(0, segmentID).findLast(seg => seg.order === leftOrder)
}

// assigns the optimal lanes for a single horizontal position (=order)
// first an ideal lane is calculated for each track (which is ~ the lane of its predecessor)
// then the nodes are sorted by their average ideal lane
// and the whole construct is then moved up or down if necessary
function generateSingleLaneAssignment(
  state: LayoutState,
  assignment: NodeAssignment[],
  order: number,
): void {
  let currentLane = 0
  const pulls: Pull[] = []
  let currentY = 20
  let prevNameIsNull = false
  let prevTrack = -1

  getIdealLanesAndCoords(state, assignment, order)
  assignment.sort(compareByIdealLane)

  assignment.forEach(node => {
    const placed = node.node === null ? undefined : state.nodes[node.node]!
    if (placed !== undefined) {
      if (prevNameIsNull) {
        currentY -= 10
      }
      placed.y = currentY
      placed.contentHeight = 0
      prevNameIsNull = false
    } else {
      if (prevNameIsNull) {
        currentY -= 25
      } else if (currentY > 20) {
        currentY -= 10
      }
      prevNameIsNull = true
    }

    node.tracks.sort(compareByIdealLane)
    node.tracks.forEach(track => {
      const { path, width } = state.tracks[track.trackID]!
      if (
        track.trackID === prevTrack &&
        placed === undefined &&
        prevNameIsNull
      ) {
        currentY += 10
      }
      path[track.segmentID]!.lane = currentLane
      path[track.segmentID]!.y = currentY
      if (typeof track.idealY === 'number') {
        pulls.push({ by: track.idealY - currentY, weight: width })
      }
      currentLane += 1
      currentY += width
      if (placed !== undefined) {
        placed.contentHeight += width
      }
      prevTrack = track.trackID
    })
    currentY += 25
  })

  adjustVertically(state, assignment, pulls)
}

// A shift a tube wants, and how much it counts: the tube's width
interface Pull {
  by: number
  weight: number
}

// The first of `pulls` that leaves the least of (px short of it) x weight over
// them all, which is a weighted median of them; 0 with none
function cheapestShift(pulls: readonly Pull[]): number {
  const sorted = pulls.toSorted((a, b) => a.by - b.by)
  const total = sorted.reduce((sum, { weight }) => sum + weight, 0)
  // summed fractions of a px miss a half they should reach
  const rounding = total * 1e-9
  let below = 0
  let least: number | undefined
  let most: number | undefined
  for (const { by, weight } of sorted) {
    below += weight
    if (least === undefined && 2 * below >= total - rounding) {
      least = by
    }
    if (most === undefined && 2 * below > total + rounding) {
      most = by
    }
  }
  return (
    pulls.find(({ by }) => by >= least! && by <= (most ?? Infinity))?.by ?? 0
  )
}

// Moves every haplotype of one order slot up or down together, by the shift
// that moves them least from the slot before
function adjustVertically(
  state: LayoutState,
  assignment: NodeAssignment[],
  pulls: readonly Pull[],
): void {
  const shift = cheapestShift(pulls)
  assignment.forEach(node => {
    if (node.node !== null) {
      state.nodes[node.node]!.y += shift
    }
    node.tracks.forEach(track => {
      const seg = state.tracks[track.trackID]!.path[track.segmentID]!
      seg.y = seg.y! + shift
    })
  })
}

// Budge down all nodes and out-of-node tracks below this node by this amount
export function adjustVertically3(
  state: LayoutState,
  node: LayoutNode,
  adjustBy: number,
): void {
  if (node.order < 0 || state.assignments[node.order] === undefined) {
    return
  }
  state.assignments[node.order]!.forEach(assignmentNode => {
    if (assignmentNode.node !== null) {
      const aNode = state.nodes[assignmentNode.node]!
      if (aNode !== node && aNode.y > node.y) {
        aNode.y += adjustBy
        assignmentNode.tracks.forEach(track => {
          const seg = state.tracks[track.trackID]!.path[track.segmentID]!
          seg.y = seg.y! + adjustBy
        })
      }
    } else {
      // track-segment not within a node
      assignmentNode.tracks.forEach(track => {
        const seg = state.tracks[track.trackID]!.path[track.segmentID]!
        if (seg.y! >= node.y) {
          seg.y = seg.y! + adjustBy
        }
      })
    }
  })
  state.nodesPerOrder[node.order]!.forEach(nodeIndex => {
    const other = state.nodes[nodeIndex]!
    if (other !== node && other.y > node.y) {
      other.y += adjustBy
    }
  })
}

function compareByIdealLane(
  a: { idealLane?: number | undefined },
  b: { idealLane?: number | undefined },
): number {
  if (a.idealLane === undefined || b.idealLane === undefined) {
    return Number(a.idealLane === undefined) - Number(b.idealLane === undefined)
  }
  return a.idealLane - b.idealLane
}

const NARROW_WIDTH = 4

function logTubeWidth(track: TopologyTrack, invalid: number) {
  return track.count !== undefined
    ? Math.round((Math.log(Math.max(track.count, 1)) + 1) * NARROW_WIDTH)
    : track.type === 'read'
      ? NARROW_WIDTH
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
        track.type === 'read'
          ? NARROW_WIDTH
          : sizing.by === 'value'
            ? sizing.px
            : haplotypes * sizing.pxPerHaplotype
    }
  }
}
