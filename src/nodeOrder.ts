// Each node's order, its column in the map
import { MinHeap } from './minHeap.ts'

import type { LayoutState } from './state.ts'
import type { Node, Track } from './types.ts'

// adds a successor-array to each node containing the indices of the nodes coming directly after the current node
export function generateNodeSuccessors(state: LayoutState): void {
  const successorSets: Set<number>[] = state.nodes.map(() => new Set())
  const predecessorSets: Set<number>[] = state.nodes.map(() => new Set())

  const addEdges = (track: Track): void => {
    for (let i = 0; i < track.indexSequence.length - 1; i += 1) {
      const current = Math.abs(track.indexSequence[i]!)
      const follower = Math.abs(track.indexSequence[i + 1]!)
      successorSets[current]!.add(follower)
      predecessorSets[follower]!.add(current)
    }
  }

  state.tracks.forEach(addEdges)
  state.reads.forEach(addEdges)

  state.nodes.forEach((node, i) => {
    node.successors = Array.from(successorSets[i]!)
    node.predecessors = Array.from(predecessorSets[i]!)
  })
}

function generateNodeOrderOfSingleTrack(
  state: LayoutState,
  sequence: number[],
): void {
  let forwardOrder = 0
  let backwardOrder = 0
  let minOrder = 0

  sequence.forEach(nodeIndex => {
    const idx = Math.abs(nodeIndex)
    if (nodeIndex < 0) {
      const order = (state.nodeOrders[idx] ??= backwardOrder)
      if (order < minOrder) {
        minOrder = order
      }
      forwardOrder = order
      backwardOrder = order - 1
    } else {
      const order = (state.nodeOrders[idx] ??= forwardOrder)
      forwardOrder = order + 1
      backwardOrder = order
    }
  })
  if (minOrder < 0) {
    increaseOrderForAllNodes(state, -minOrder)
  }
}

// calculate the order-value of nodes contained in sequence which are to the left of the first node which already has an order-value
function generateNodeOrderTrackBeginning(
  state: LayoutState,
  sequence: number[],
): number | null {
  let anchorIndex = 0
  let minOrder = 0

  while (
    anchorIndex < sequence.length &&
    state.nodeOrders[Math.abs(sequence[anchorIndex]!)] === undefined
  ) {
    anchorIndex += 1 // anchor = first node in common with existing graph
  }
  if (anchorIndex >= sequence.length) {
    return null
  }

  const anchorSeqVal = sequence[anchorIndex]!
  let currentOrder: number
  let increment: number
  if (anchorSeqVal >= 0) {
    currentOrder = state.nodeOrders[anchorSeqVal]! - 1
    increment = -1
  } else {
    currentOrder = state.nodeOrders[-anchorSeqVal]! + 1
    increment = 1
  }

  for (let j = anchorIndex - 1; j >= 0; j -= 1) {
    // assign order to nodes which are left of anchor node
    const idx = Math.abs(sequence[j]!)
    if (state.nodeOrders[idx] === undefined) {
      state.nodeOrders[idx] = currentOrder
      minOrder = Math.min(minOrder, currentOrder)
      currentOrder += increment
    }
  }

  if (minOrder < 0) {
    increaseOrderForAllNodes(state, -minOrder)
  }
  return anchorIndex
}

// Sentinel order for nodes no track or read reaches.
export const UNREACHABLE_ORDER = -1

// Replace every unassigned entry, holes included, with UNREACHABLE_ORDER
function fillUnassignedOrders(
  orders: readonly (number | undefined)[],
): number[] {
  return Array.from(orders, order => order ?? UNREACHABLE_ORDER)
}

// increaseOrderForSuccessors can move every node off an order, and
// generateSVGShapesFromPath has no x for a lane change at an empty order, so
// the used orders are renumbered 0, 1, 2, ...
export function compactOrders(orders: readonly number[]): number[] {
  const used = [...new Set(orders.filter(order => order >= 0))].sort(
    (a, b) => a - b,
  )
  const rank = new Map(used.map((order, i) => [order, i]))
  return orders.map(order => rank.get(order) ?? order)
}

// generate global sequence of nodes from left to right, starting with first track and adding other tracks sequentially
export function generateNodeOrder(state: LayoutState): void {
  let modifiedSequence: number[]
  let currentOrder: number
  let leftIndex: number
  let minOrder = 0
  const reachability: ReachabilityScratch = {
    stamp: new Int32Array(state.nodes.length),
    generation: 0,
  }

  // fill() makes the array dense: `new Array(n)` alone is all holes, which
  // forEach skips, so neither the sentinel pass nor the copy-back below ran.
  state.nodeOrders = new Array<number | undefined>(state.nodes.length).fill(
    undefined,
  )
  // Widened to Node, whose order is optional, to clear the previous run's orders
  state.nodes.forEach((node: Node) => {
    node.order = undefined
  })

  const orderFrom = (sequence: number[], firstOrderedIndex: number) => {
    let rightIndex = firstOrderedIndex
    modifiedSequence = uninvert(sequence)

    while (rightIndex < modifiedSequence.length) {
      // move right until the end of the sequence
      leftIndex = rightIndex
      rightIndex += 1
      while (
        rightIndex < modifiedSequence.length &&
        state.nodeOrders[modifiedSequence[rightIndex]!] === undefined
      ) {
        rightIndex += 1
      }

      if (rightIndex < modifiedSequence.length) {
        // middle segment between two anchors
        currentOrder = state.nodeOrders[modifiedSequence[leftIndex]!]! + 1
        for (let j = leftIndex + 1; j < rightIndex; j += 1) {
          state.nodeOrders[modifiedSequence[j]!] = currentOrder
          currentOrder += 1
        }

        if (
          state.nodeOrders[modifiedSequence[rightIndex]!]! >
          state.nodeOrders[modifiedSequence[leftIndex]!]!
        ) {
          if (state.nodeOrders[modifiedSequence[rightIndex]!]! < currentOrder) {
            increaseOrderForSuccessors(
              state,
              modifiedSequence[rightIndex]!,
              modifiedSequence[rightIndex - 1]!,
              currentOrder,
            )
          }
        } else {
          if (
            sequence[rightIndex]! >= 0 &&
            !isSuccessor(
              state,
              modifiedSequence[rightIndex]!,
              modifiedSequence[leftIndex]!,
              reachability,
            )
          ) {
            // no real reversal
            increaseOrderForSuccessors(
              state,
              modifiedSequence[rightIndex]!,
              modifiedSequence[rightIndex - 1]!,
              currentOrder,
            )
          } else {
            // real reversal
            if (
              sequence[leftIndex]! < 0 ||
              (state.nodes[modifiedSequence[leftIndex + 1]!]!.degree < 2 &&
                state.nodeOrders[modifiedSequence[rightIndex]!]! <
                  state.nodeOrders[modifiedSequence[leftIndex]!]!)
            ) {
              currentOrder = state.nodeOrders[modifiedSequence[leftIndex]!]! - 1
              for (let j = leftIndex + 1; j < rightIndex; j += 1) {
                state.nodeOrders[modifiedSequence[j]!] = currentOrder
                minOrder = Math.min(minOrder, currentOrder)
                currentOrder -= 1
              }
            }
          }
        }
      } else {
        // right segment to the right of last anchor
        if (sequence[leftIndex]! >= 0) {
          // elongate towards the right
          currentOrder = state.nodeOrders[modifiedSequence[leftIndex]!]! + 1
          for (let j = leftIndex + 1; j < modifiedSequence.length; j += 1) {
            const idx = modifiedSequence[j]!
            if (state.nodeOrders[idx] === undefined) {
              state.nodeOrders[idx] = currentOrder
              currentOrder += 1
            }
          }
        } else {
          // elongate towards the left
          currentOrder = state.nodeOrders[modifiedSequence[leftIndex]!]! - 1
          for (let j = leftIndex + 1; j < modifiedSequence.length; j += 1) {
            const idx = modifiedSequence[j]!
            if (state.nodeOrders[idx] === undefined) {
              state.nodeOrders[idx] = currentOrder
              minOrder = Math.min(minOrder, currentOrder)
              currentOrder -= 1
            }
          }
        }
      }
    }
  }
  const orderAlong = (sequence: number[]) => {
    const firstOrderedIndex = generateNodeOrderTrackBeginning(state, sequence)
    if (firstOrderedIndex !== null) {
      orderFrom(sequence, firstOrderedIndex)
    }
    return firstOrderedIndex !== null
  }

  generateNodeOrderOfSingleTrack(state, state.tracks[0]!.indexSequence)
  for (const track of state.tracks.slice(1)) {
    if (!orderAlong(track.indexSequence)) {
      generateNodeOrderOfSingleTrack(state, track.indexSequence)
    }
  }
  let unordered: readonly Track[] = state.reads
  for (let orderedAny = true; orderedAny;) {
    const left = unordered.filter(read => !orderAlong(read.indexSequence))
    orderedAny = left.length < unordered.length
    unordered = left
  }
  const unreached = new Set(unordered)
  state.reads = state.reads.filter(read => !unreached.has(read))

  if (minOrder < 0) {
    increaseOrderForAllNodes(state, -minOrder)
  }

  // Nodes unreachable from any track get UNREACHABLE_ORDER so every node ends
  // up with a defined order; downstream code uses `order >= 0` to skip them.
  state.nodeOrders = compactOrders(fillUnassignedOrders(state.nodeOrders))
  state.nodes.forEach((node, i) => {
    node.order = state.nodeOrders[i]!
  })
}

// Reusable visited-set for the reachability searches in generateNodeOrder.
// Stamping with a generation counter avoids reallocating (and re-zeroing) an
// array of nodes.length booleans on every call.
interface ReachabilityScratch {
  stamp: Int32Array
  generation: number
}

function isSuccessor(
  state: LayoutState,
  first: number,
  second: number,
  scratch: ReachabilityScratch,
): boolean {
  scratch.generation += 1
  const { stamp, generation } = scratch
  const stack: number[] = [first]
  stamp[first] = generation
  while (stack.length > 0) {
    const current = stack.pop()!
    if (current === second) {
      return true
    }
    for (const childIndex of state.nodes[current]!.successors) {
      if (stamp[childIndex] !== generation) {
        stamp[childIndex] = generation
        stack.push(childIndex)
      }
    }
  }
  return false
}

// get order number of the rightmost node
export function getMaxOrder(state: LayoutState): number {
  let max = -1
  state.nodeOrders.forEach(order => {
    if (order !== undefined && order > max) {
      max = order
    }
  })
  return max
}

// generates sequence keeping the order but switching all reversed (negative) nodes to forward nodes
function uninvert(sequence: number[]): number[] {
  return sequence.map(v => Math.abs(v))
}

// increases the order-value of all nodes by amount
function increaseOrderForAllNodes(state: LayoutState, amount: number): void {
  state.nodeOrders.forEach((order, i) => {
    if (order !== undefined) {
      state.nodeOrders[i] = order + amount
    }
  })
}

// Raises startingNode to newOrder and each node right of it that a raise
// reaches to one more than the node that reached it, keeping the highest. A
// raise only passes to nodes further right in the orders as they stood, so
// taking nodes in that order settles each once. Taken first in first out,
// a node was passed on again at each higher raise, and behind a chain of
// bubbles the queue grew with the square of the chain.
function increaseOrderForSuccessors(
  state: LayoutState,
  startingNode: number,
  tabuNode: number,
  newOrder: number,
): void {
  const orders = state.nodeOrders
  const increasedOrders = new Map<number, number>()
  const pending = new MinHeap<number>(node => orders[node]!)
  const raise = (node: number, order: number) => {
    const old = orders[node]
    if (
      old !== undefined &&
      old < order &&
      (increasedOrders.get(node) ?? -Infinity) < order
    ) {
      if (!increasedOrders.has(node)) {
        pending.push(node)
      }
      increasedOrders.set(node, order)
    }
  }
  const passOn = (from: number, to: readonly number[], order: number) => {
    for (const next of to) {
      if (orders[next]! > orders[from]! && next !== tabuNode) {
        raise(next, order)
      }
    }
  }

  raise(startingNode, newOrder)
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    const order = increasedOrders.get(node)! + 1
    passOn(node, state.nodes[node]!.successors, order)
    if (node !== startingNode) {
      passOn(node, state.nodes[node]!.predecessors, order)
    }
  }

  increasedOrders.forEach((value, key) => {
    orders[key] = value
  })
}

// calculates the node degree: the number of tracks passing through the node / the node height
export function generateNodeDegree(state: LayoutState): void {
  state.nodes.forEach(node => {
    node.tracks = []
  })

  state.tracks.forEach(track => {
    track.indexSequence.forEach(nodeIndex => {
      state.nodes[Math.abs(nodeIndex)]!.tracks.push(track.id)
    })
  })

  state.nodes.forEach(node => {
    node.degree = node.tracks.length
  })
}
