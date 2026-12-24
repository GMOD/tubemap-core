// The `merge` step: chains of nodes with no branch between them become one node
import { pushAll } from './pushAll.ts'
import { forward, isReverse, reverse } from './strand.ts'

import type { LayoutState } from './state.ts'
import type { Mismatch, ReadSequenceEntry } from './types.ts'

// A node's distinct neighbors on one side, kept only as far as the merge
// needs them: none, exactly one, or several. A neighbor is a signed node index,
// or TRACK_END where a haplotype starts or stops.
interface Neighbors {
  first: Int32Array
  count: Uint8Array
}

const TRACK_END = 0

function noNeighbors(nodeCount: number): Neighbors {
  return { first: new Int32Array(nodeCount), count: new Uint8Array(nodeCount) }
}

function addNeighbor(
  neighbors: Neighbors,
  index: number,
  neighbor: number,
): void {
  const count = neighbors.count[index]!
  if (count === 0) {
    neighbors.first[index] = neighbor
    neighbors.count[index] = 1
  } else if (count === 1 && neighbors.first[index] !== neighbor) {
    neighbors.count[index] = 2
  }
}

// Leaves a node several neighbors, so that it merges with none
function standsAlone(neighbors: Neighbors, index: number): void {
  neighbors.count[index] = 2
}

// The index of a node's one neighbor on this side, or 0 when it has none,
// several, or a track end.
function soleNeighbor(neighbors: Neighbors, index: number): number {
  return neighbors.count[index] === 1 ? Math.abs(neighbors.first[index]!) : 0
}

// remove redundant nodes
// two nodes A and B can be merged if all tracks leaving A go directly into B
// and all tracks entering B come directly from A
// (plus no inversions involved), unless either states a box of its own or
// `merge: false`
// The caller has to index the nodes and sequences again.
export function mergeNodes(state: LayoutState): void {
  const pred = noNeighbors(state.nodes.length)
  const succ = noNeighbors(state.nodes.length)
  state.nodes.forEach(({ boxWidth, merge }, i) => {
    if (boxWidth !== undefined || merge === false) {
      standsAlone(pred, i)
      standsAlone(succ, i)
    }
  })
  const signedIndexOf = new Map<string, number>()
  const visit = (nodeName: string): number => {
    let signed = signedIndexOf.get(nodeName)
    if (signed === undefined) {
      const index = state.nodeMap.get(forward(nodeName))!
      signed = isReverse(nodeName) ? -index : index
      signedIndexOf.set(nodeName, signed)
    }
    return signed
  }

  const tracksAndReads = state.tracks.concat(state.reads)

  // A reverse visit on either side adds both orientations of the neighbor, so
  // no merge happens across an inversion.
  tracksAndReads.forEach(track => {
    const { sequence } = track
    const isHaplotype = track.type === 'haplotype'
    const last = sequence.length - 1
    let previous = TRACK_END
    let current = last >= 0 ? visit(sequence[0]!) : TRACK_END
    for (let i = 0; i <= last; i += 1) {
      const next = i < last ? visit(sequence[i + 1]!) : TRACK_END
      if (current > 0) {
        if (i > 0) {
          addNeighbor(pred, current, previous)
          if (previous < 0) {
            addNeighbor(pred, current, -previous)
          }
        } else if (isHaplotype) {
          addNeighbor(pred, current, TRACK_END)
        }
        if (i < last) {
          addNeighbor(succ, current, next)
          if (next < 0) {
            addNeighbor(succ, current, -next)
          }
        } else if (isHaplotype) {
          addNeighbor(succ, current, TRACK_END)
        }
      } else {
        const index = -current
        if (i > 0) {
          addNeighbor(succ, index, -previous)
          if (previous > 0) {
            addNeighbor(succ, index, previous)
          }
        } else if (isHaplotype) {
          addNeighbor(succ, index, TRACK_END)
        }
        if (i < last) {
          addNeighbor(pred, index, -next)
          if (next > 0) {
            addNeighbor(pred, index, next)
          }
        } else if (isHaplotype) {
          addNeighbor(pred, index, TRACK_END)
        }
      }
      previous = current
      current = next
    }
  })

  const absorbed = new Uint8Array(state.nodes.length)
  state.nodes.forEach((_, i) => {
    if (mergeableWithPred(i, pred, succ)) {
      absorbed[i] = 1
    }
  })

  // Merge each run into its first node, noting the node every run member
  // merges into and where the member's bases start and end within it.
  const origin = new Int32Array(state.nodes.length)
  const start = new Float64Array(state.nodes.length)
  const end = new Float64Array(state.nodes.length)
  state.nodes.forEach((node, head) => {
    if (absorbed[head] === 1) {
      return
    }
    origin[head] = head
    end[head] = node.sequenceLength
    for (let donor = head; mergeableWithSucc(donor, pred, succ);) {
      donor = soleNeighbor(succ, donor)
      origin[donor] = head
      start[donor] = node.sequenceLength
      node.sequenceLength += state.nodes[donor]!.sequenceLength
      node.seq += state.nodes[donor]!.seq
      pushAll(node.members, state.nodes[donor]!.members)
      end[donor] = node.sequenceLength
    }
  })

  // A read's offsets and mismatch positions count along the strand it visits
  // a node on: from the left end of a forward visit, the right end of a
  // reverse one. A forward visit to an absorbed node folds into the visit
  // before it, a reverse one into the visit after it.
  state.reads.forEach(read => {
    const { sequence } = read
    const mismatchesAt = mismatchesByVisit(sequence, read.sequenceNew)
    const shift = (nodeName: string): number => {
      const index = Math.abs(visit(nodeName))
      return isReverse(nodeName)
        ? state.nodes[origin[index]!]!.sequenceLength - end[index]!
        : start[index]!
    }
    const last = sequence.length - 1
    read.firstNodeOffset = (read.firstNodeOffset ?? 0) + shift(sequence[0]!)
    read.finalNodeCoverLength =
      (read.finalNodeCoverLength ?? 0) + shift(sequence[last]!)

    const mergedSequence: string[] = []
    const mergedEntries: ReadSequenceEntry[] = []
    let carried: Mismatch[] = []
    sequence.forEach((nodeName, i) => {
      const index = Math.abs(visit(nodeName))
      const mismatches = mismatchesAt[i]!
      const by = shift(nodeName)
      mismatches.forEach(mismatch => {
        mismatch.pos += by
      })
      if (absorbed[index] === 1 && !isReverse(nodeName) && i > 0) {
        pushAll(mergedEntries.at(-1)!.mismatches, mismatches)
      } else if (absorbed[index] === 1 && isReverse(nodeName) && i < last) {
        pushAll(carried, mismatches)
      } else {
        const name = state.nodes[origin[index]!]!.name
        const merged = isReverse(nodeName) ? reverse(name) : name
        mergedSequence.push(merged)
        mergedEntries.push({
          nodeName: merged,
          mismatches: carried.concat(mismatches),
        })
        carried = []
      }
    })
    read.sequence = mergedSequence
    if (read.sequenceNew !== undefined) {
      read.sequenceNew = mergedEntries
    }
  })

  state.tracks.forEach(track => {
    const { sequence } = track
    let kept = 0
    for (const nodeName of sequence) {
      if (absorbed[Math.abs(visit(nodeName))] === 0) {
        sequence[kept] = nodeName
        kept += 1
      }
    }
    sequence.length = kept
  })

  let kept = 1
  for (let i = 1; i < state.nodes.length; i += 1) {
    if (absorbed[i] === 0) {
      state.nodes[kept] = state.nodes[i]!
      kept += 1
    }
  }
  state.nodes.length = kept
}

// each entry belongs to the next visit of its node, as readMismatches has it
function mismatchesByVisit(
  sequence: readonly string[],
  entries: readonly ReadSequenceEntry[] = [],
) {
  const byVisit = sequence.map((): Mismatch[] => [])
  let from = 0
  for (const { nodeName, mismatches } of entries) {
    let at = from
    while (
      at < sequence.length &&
      forward(sequence[at]!) !== forward(nodeName)
    ) {
      at += 1
    }
    if (at < sequence.length) {
      pushAll(byVisit[at]!, mismatches)
      from = at + 1
    }
  }
  return byVisit
}

function mergeableWithPred(
  index: number,
  pred: Neighbors,
  succ: Neighbors,
): boolean {
  const predecessor = soleNeighbor(pred, index)
  return predecessor !== 0 && soleNeighbor(succ, predecessor) !== 0
}

function mergeableWithSucc(
  index: number,
  pred: Neighbors,
  succ: Neighbors,
): boolean {
  const successor = soleNeighbor(succ, index)
  return successor !== 0 && soleNeighbor(pred, successor) !== 0
}
