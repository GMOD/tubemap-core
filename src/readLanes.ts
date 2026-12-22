// The reads' and bands' lanes: rows under the haplotypes of each node, and lanes
// under each column for those passing it
import { groupBy } from './groupBy.ts'
import { adjustVertically3, basicPath } from './lanes.ts'
import { compareNodesByOrder } from './state.ts'

import type { LayoutState, MaybeUnplacedNode, MaybeUnset } from './state.ts'
import type { LayoutNode, Node, Track } from './types.ts'

// generates attributes (node.y, node.contentHeight) for nodes without tracks, only reads
export function generateReadOnlyNodeAttributes(state: LayoutState): void {
  state.nodesPerOrder = Array.from({ length: state.maxOrder + 1 }, () => [])

  const orderY = new Map<number, number>()
  state.nodes.forEach((node: MaybeUnplacedNode) => {
    if (node.y !== undefined) {
      setMapToMax(orderY, node.order, node.y + node.contentHeight)
    }
  })

  // for order values where there is no node with haplotypes, orderY is calculated via tracks
  state.tracks.forEach(track => {
    if (track.type === 'haplotype') {
      track.path.forEach(step => {
        setMapToMax(orderY, step.order, (step.y ?? 0) + track.width)
      })
    }
  })

  state.nodes.forEach((node: MaybeUnplacedNode, i) => {
    if (node.order >= 0 && node.y === undefined) {
      node.y = (orderY.get(node.order) ?? 0) + 25
      node.contentHeight = 0
      orderY.set(node.order, node.y)
      state.nodesPerOrder[node.order]!.push(i)
    }
  })
}

function setMapToMax<K>(map: Map<K, number>, key: K, value: number): void {
  const existing = map.get(key)
  if (existing === undefined) {
    map.set(key, value)
  } else {
    map.set(key, Math.max(existing, value))
  }
}

export const READ_WIDTH = 7

// add info about reads to nodes (incoming, outgoing and internal reads)
function assignReadsToNodes(state: LayoutState): void {
  state.nodes.forEach(node => {
    node.incomingReads = []
    node.outgoingReads = []
    node.internalReads = []
  })
  state.reads.forEach((read: MaybeUnset<Track, 'width'>, idx) => {
    // bands arrive sized by their crossing count
    if (read.width === undefined || read.width === 0) {
      read.width = READ_WIDTH
    }
    read.path.forEach((segment, pathIdx) => {
      if (segment.node === null) {
        return
      }
      const node = state.nodes[segment.node]!
      if (read.path.length === 1) {
        node.internalReads.push(idx)
      } else if (pathIdx === 0) {
        node.outgoingReads.push([idx, pathIdx])
      } else {
        node.incomingReads.push([idx, pathIdx])
      }
    })
  })
}

// calculate paths (incl. correct y coordinate) for all reads
export function placeReads(state: LayoutState): void {
  state.reads.forEach(read => {
    read.path = basicPath(state, read)
  })
  assignReadsToNodes(state)

  // placed nodes by order, then by y-coordinate
  const sortedNodes = state.nodes.filter(node => node.order >= 0)
  sortedNodes.sort(compareNodesByOrder)

  // One set per layer and source track: haplotype bands, then each read file
  const sets = new Map<
    string,
    { layer: number; source: number; reads: Set<number> }
  >()
  for (let i = 0; i < state.reads.length; i++) {
    const read = state.reads[i]!
    const layer = read.haplotypeShare === undefined ? 1 : 0
    const source = read.sourceTrackID
    const key = `${layer}:${source}`
    const set = sets.get(key)
    if (set === undefined) {
      sets.set(key, { layer, source, reads: new Set([i]) })
    } else {
      set.reads.add(i)
    }
  }
  const orderedSets = [...sets.values()].sort(
    (a, b) => a.layer - b.layer || a.source - b.source,
  )

  // A margin sets each set apart from the one above it
  const topMargin = orderedSets.length > 1 ? READ_WIDTH : 0
  sortedNodes.forEach(node => {
    for (const { reads } of orderedSets) {
      placeReadSet(state, reads, node, topMargin)
    }
  })

  // the lanes below each column, for segments that pass it without a node
  const bottomY = calculateBottomY(state)
  const lanes = state.reads.flatMap(read =>
    read.path.flatMap((segment, pathIndex) =>
      segment.node === null
        ? [
            {
              read,
              segment,
              rank: [
                segment.order,
                read.sourceTrackID,
                ...laneRank(read, pathIndex),
              ],
            },
          ]
        : [],
    ),
  )
  lanes.sort((a, b) => compareRanks(a.rank, b.rank))
  for (const { read, segment } of lanes) {
    segment.y = bottomY[segment.order]!
    bottomY[segment.order]! += read.width
  }
}

function compareRanks(a: readonly number[], b: readonly number[]) {
  const differ = a.findIndex((value, i) => value !== b[i])
  return differ === -1 || differ >= b.length
    ? a.length - b.length
    : a[differ]! - b[differ]!
}

// A run of lanes ranks by the node at its left end, which the left-to-right
// sweep has placed: nearest column first, runs turning beside it nested
function laneRank(read: Track, laneIndex: number) {
  const step = read.path[laneIndex]!.isForward ? -1 : 1
  let end = laneIndex
  while (read.path[end]!.node === null) {
    end += step
  }
  const { order, y } = read.path[end]!
  const turns = read.path[end - step]!.order === order
  return [-order, turns ? 1 : 0, turns ? -y! : y!]
}

// A row on a node ranks by the node or lane it meets in the column to its left
function leftRank(read: Track, pathIndex: number) {
  const segment = read.path[pathIndex]!
  const leftIndex = segment.isForward ? pathIndex - 1 : pathIndex + 1
  const left = read.path[leftIndex]
  return left === undefined || left.order !== segment.order - 1
    ? undefined
    : left.node === null
      ? [1, ...laneRank(read, leftIndex)]
      : [0, left.y!]
}

function compareLeftRanks(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined,
) {
  return a === undefined || b === undefined
    ? (a === undefined ? 1 : 0) - (b === undefined ? 1 : 0)
    : compareRanks(a, b)
}

// Place a particular collection of reads, identified by a list of read
// numbers, into the given node at the right Y coordinates. All reads in all
// nodes above it, and no reads in any nodes below it, are already placed.
// Makes the given node bigger if needed and moves other nodes down if needed.
// If topMargin is set, applies that amount of spacing down from whatever is above the reads.
function placeReadSet(
  state: LayoutState,
  toPlace: Set<number>,
  node: LayoutNode,
  topMargin: number,
): void {
  const ranked = (entries: readonly [number, number][]) =>
    entries
      .filter(([readID]) => toPlace.has(readID))
      .map(entry => ({
        entry,
        left: leftRank(state.reads[entry[0]]!, entry[1]),
      }))
  // a read starting here that runs off the node's left edge shares no row
  const starting = groupBy(ranked(node.outgoingReads), ({ left }) =>
    left === undefined ? 'right' : 'left',
  )
  const stacked = [
    ...ranked(node.incomingReads),
    ...(starting.get('left') ?? []),
  ]
  const outgoingReads = (starting.get('right') ?? []).map(({ entry }) => entry)
  const internalReads = node.internalReads.filter(readID => toPlace.has(readID))

  // Only actually use the top margin if we have any reads on the node.
  if (
    stacked.length === 0 &&
    outgoingReads.length === 0 &&
    internalReads.length === 0
  ) {
    topMargin = 0
  }

  // twice the margin, as sequenceTubeMap spaces them, keeps reads out of the
  // lanes beside them
  const startY = node.y + node.contentHeight + topMargin * 2

  // Sort incoming reads by what they meet to the left, then by how far back
  // along each path its last placed segment is (decisionStep: the smallest
  // k >= 1 where path[pathIdx - k].y is set, or pathIdx + 1 when none is) and
  // then by that segment's y
  const incomingKeys = stacked.map(({ entry, left }) => {
    const [readID, pathIdx] = entry
    const path = state.reads[readID]!.path
    let decisionStep = pathIdx + 1
    let foundY: number | undefined
    for (let k = 1; k <= pathIdx; k++) {
      const y = path[pathIdx - k]?.y
      if (y !== undefined) {
        decisionStep = k
        foundY = y
        break
      }
    }
    return { entry, left, decisionStep, y: foundY }
  })
  incomingKeys.sort(
    (a, b) => compareLeftRanks(a.left, b.left) || compareIncomingReadKeys(a, b),
  )
  const incomingReads = incomingKeys.map(k => k.entry)

  let currentY = startY
  const incomingAt = new Map<number, Span>()
  incomingReads.forEach(([readID, pathIdx]) => {
    const read = state.reads[readID]!
    read.path[pathIdx]!.y = currentY
    incomingAt.set(currentY, forwardStrandSpan(read, pathIdx, node))
    currentY += read.width
  })
  let maxY = currentY

  outgoingReads.sort((a, b) =>
    compareReadOutgoingSegmentsByGoingTo(state, a, b),
  )

  const outgoingAt = new Map<number, Span>()
  currentY = startY
  outgoingReads.forEach(([readID, pathIdx]) => {
    const read = state.reads[readID]!
    const span = forwardStrandSpan(read, pathIdx, node)
    read.path[pathIdx]!.y = currentY
    outgoingAt.set(currentY, span)
    // an incoming read shares its row with one a base or more clear of it,
    // which lets the bands either side of a 1 bp node share one
    const incoming = incomingAt.get(currentY)
    if (incoming === undefined || basesBetween(incoming, span) >= 1) {
      currentY += read.width
      maxY = Math.max(maxY, currentY)
    } else {
      // otherwise push down incoming reads to make place for outgoing Read
      const moved = incomingReads.flatMap(([id, idx]) => {
        const pushed = state.reads[id]!
        const segment = pushed.path[idx]!
        return segment.y !== undefined && segment.y >= currentY
          ? [
              {
                segment,
                y: segment.y,
                held: forwardStrandSpan(pushed, idx, node),
              },
            ]
          : []
      })
      for (const { y } of moved) {
        incomingAt.delete(y)
      }
      for (const { segment, y, held } of moved) {
        segment.y = y + read.width
        incomingAt.set(segment.y, held)
      }
      currentY += read.width
      maxY += read.width
    }
  })

  internalReads.sort((a, b) => compareInternalReads(state, a, b))

  // sorted by start, so the last placed in a row stands for those before it
  const internalAt = new Map<number, Span>()
  internalReads.forEach(readIdx => {
    const read = state.reads[readIdx]!
    const span = forwardStrandSpan(read, 0, node)
    const fits = (y: number) =>
      [incomingAt.get(y), outgoingAt.get(y), internalAt.get(y)].every(
        other =>
          other === undefined ||
          span.start - other.end >= 2 ||
          other.start - span.end >= 3,
      )
    currentY = startY
    while (!fits(currentY)) {
      currentY += read.width
    }
    read.path[0]!.y = currentY
    internalAt.set(currentY, span)
    maxY = Math.max(maxY, currentY)
  })

  // adjust node height and move other nodes vertically down
  const heightIncrease = maxY - node.y - node.contentHeight
  node.contentHeight += heightIncrease
  adjustVertically3(state, node, heightIncrease)
}

// The decorated sort key for one incoming read segment; see the comment in
// placeReadSet for how it is derived
interface IncomingReadKey {
  decisionStep: number
  y: number | undefined
}

// Smaller decisionStep wins. On a tie, entries that walked off the front of the
// path (no defined y) sort first and tie with each other; otherwise compare y.
function compareIncomingReadKeys(
  a: IncomingReadKey,
  b: IncomingReadKey,
): number {
  if (a.decisionStep !== b.decisionStep) {
    return a.decisionStep - b.decisionStep
  }
  if (a.y === undefined || b.y === undefined) {
    return (a.y === undefined ? 0 : 1) - (b.y === undefined ? 0 : 1)
  }
  return a.y - b.y
}

interface Span {
  start: number
  end: number
}

function forwardStrandSpan(read: Track, pathIndex: number, node: Node): Span {
  const from = pathIndex === 0 ? (read.firstNodeOffset ?? 0) : 0
  const to =
    pathIndex === read.path.length - 1
      ? (read.finalNodeCoverLength ?? 0)
      : node.sequenceLength
  return read.path[pathIndex]!.isForward
    ? { start: from, end: to }
    : { start: node.sequenceLength - to, end: node.sequenceLength - from }
}

function basesBetween(a: Span, b: Span) {
  return Math.max(b.start - a.end, a.start - b.end)
}

// Order reads leaving a node by the y of each one's last placed segment, else
// by the node where their paths part, else by where each starts and ends
function compareReadOutgoingSegmentsByGoingTo(
  state: LayoutState,
  [readIndexA, pathIndexA]: [number, number],
  [readIndexB, pathIndexB]: [number, number],
): number {
  const readA = state.reads[readIndexA]!
  const readB = state.reads[readIndexB]!
  const lastYA = readA.path.findLast(seg => seg.y !== undefined)?.y
  const lastYB = readB.path.findLast(seg => seg.y !== undefined)?.y
  if (lastYA !== undefined && lastYB !== undefined) {
    return lastYA - lastYB
  }

  const nodeAt = (read: Track, i: number) => {
    const node = read.path[i]?.node
    return node === null || node === undefined
      ? null
      : (state.nodes[node] ?? null)
  }
  const nextVisit = (read: Track, i: number) => {
    let next = i + 1
    while (read.path[next]?.node === null) {
      next += 1
    }
    return next
  }
  let nodeA = nodeAt(readA, pathIndexA)
  let nodeB = nodeAt(readB, pathIndexB)
  while (nodeA !== null && nodeA === nodeB) {
    pathIndexA = nextVisit(readA, pathIndexA)
    pathIndexB = nextVisit(readB, pathIndexB)
    nodeA = nodeAt(readA, pathIndexA)
    nodeB = nodeAt(readB, pathIndexB)
  }
  if (nodeA !== null && nodeB !== null) {
    return compareNodesByOrder(nodeA, nodeB)
  }
  if (nodeA !== null || nodeB !== null) {
    return nodeA === null ? -1 : 1
  }
  return (
    (readA.firstNodeOffset ?? 0) - (readB.firstNodeOffset ?? 0) ||
    (readA.finalNodeCoverLength ?? 0) - (readB.finalNodeCoverLength ?? 0)
  )
}

// compare 2 reads which are completely within a single node
function compareInternalReads(
  state: LayoutState,
  idxA: number,
  idxB: number,
): number {
  const a = state.reads[idxA]!
  const b = state.reads[idxB]!
  return (
    (a.firstNodeOffset ?? 0) - (b.firstNodeOffset ?? 0) ||
    (a.finalNodeCoverLength ?? 0) - (b.finalNodeCoverLength ?? 0)
  )
}

// determine biggest y-coordinate for each order-value
function calculateBottomY(state: LayoutState): number[] {
  const bottomY = new Array<number>(state.maxOrder + 1).fill(0)

  state.nodes.forEach((node: MaybeUnplacedNode) => {
    if (node.y !== undefined) {
      bottomY[node.order] = Math.max(
        bottomY[node.order]!,
        node.y + node.contentHeight + 20,
      )
    }
  })

  state.tracks.forEach(track => {
    track.path.forEach(element => {
      bottomY[element.order] = Math.max(
        bottomY[element.order]!,
        (element.y ?? 0) + track.width,
      )
    })
  })
  return bottomY
}
