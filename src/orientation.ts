// Which way each node and haplotype runs: the passes that turn them so the
// reference and what runs with it read left to right
import { nodeByName } from './state.ts'
import {
  flip,
  forward,
  isReverse,
  mirroredMismatch,
  turnNode,
} from './strand.ts'

import type { LayoutState } from './state.ts'
import type { Track } from './types.ts'

// Turn around every node the given track visits in reverse before it visits
// it forward, so that track reads left to right, and flip every track's and
// read's visits to those nodes to match, as switchNodeOrientationForPaths
// does for the nodes it switches.
export function straightenTrack(state: LayoutState, index: number): void {
  const nodesToInvert = new Set<string>()
  const visitedForward = new Set<string>()
  for (const visit of state.tracks[index]!.sequence) {
    if (!isReverse(visit)) {
      visitedForward.add(visit)
    } else if (!visitedForward.has(forward(visit))) {
      nodesToInvert.add(forward(visit))
    }
  }
  if (nodesToInvert.size === 0) {
    return
  }

  for (const { sequence } of [...state.tracks, ...state.reads]) {
    for (let j = 0; j < sequence.length; j += 1) {
      if (nodesToInvert.has(forward(sequence[j]!))) {
        sequence[j] = flip(sequence[j]!)
      }
    }
  }

  state.nodes.forEach(node => {
    if (nodesToInvert.has(node.name)) {
      turnNode(node)
    }
  })
}

// Turn each read that visits only reverse nodes around to visit them forward
export function reverseReversedReads(
  state: LayoutState,
  reads: readonly Track[] = state.reads,
): void {
  reads.forEach(read => {
    if (!read.sequence.every(isReverse)) {
      return
    }
    // each turn flips the strand, since a later node switch can turn a read
    // back and a read can arrive already flagged reverse
    read.is_reverse = read.is_reverse !== true
    read.sequence = read.sequence.toReversed().map(forward)
    if (read.sequenceNew !== undefined) {
      read.sequenceNew = read.sequenceNew.toReversed()
    }
    for (const entry of read.sequenceNew ?? []) {
      entry.nodeName = forward(entry.nodeName)
      // readMismatches draws none of the edits on a node that was not given
      const node = state.nodes[state.nodeMap.get(entry.nodeName) ?? 0]
      if (node !== undefined) {
        entry.mismatches = entry.mismatches.map(mm =>
          mirroredMismatch(mm, node.sequenceLength),
        )
      }
    }

    const firstOffset = read.firstNodeOffset ?? 0
    const firstLen = nodeByName(state, read.sequence[0]!).sequenceLength
    const lastLen = nodeByName(state, read.sequence.at(-1)!).sequenceLength
    read.firstNodeOffset = firstLen - (read.finalNodeCoverLength ?? 0)
    read.finalNodeCoverLength = lastLen - firstOffset
  })
}

// Orient the nodes to suit the tracks and reads
export function switchNodeOrientation(state: LayoutState): void {
  switchNodeOrientationForPaths(
    state,
    [...state.tracks.slice(1), ...state.reads],
    state.tracks[0]!,
  )
}

// If more of the given paths pass through a specific node in reverse direction than in
// regular direction, switch its orientation. Nodes the pivot path visits
// forward keep theirs. Processes all paths' nodes in place, reading each
// visit's node from its indexSequence, which must match its sequence.
function switchNodeOrientationForPaths(
  state: LayoutState,
  paths: Track[],
  pivotPath: Track,
): void {
  const scores = new Int32Array(state.nodes.length)
  const onPivot = new Uint8Array(state.nodes.length)
  for (const nodeName of pivotPath.sequence) {
    const index = isReverse(nodeName) ? undefined : state.nodeMap.get(nodeName)
    if (index !== undefined) {
      onPivot[index] = 1
    }
  }

  for (const path of paths) {
    const { sequence, indexSequence } = path
    const last = indexSequence.length - 1
    for (let j = 0; j <= last; j += 1) {
      const index = Math.abs(indexSequence[j]!)
      if (onPivot[index] === 1) {
        continue
      }
      const order = state.nodes[index]!.order
      const prevOrder =
        j > 0 ? state.nodes[Math.abs(indexSequence[j - 1]!)]!.order : undefined
      const nextOrder =
        j < last
          ? state.nodes[Math.abs(indexSequence[j + 1]!)]!.order
          : undefined
      // A reverse visit votes for switching when the path runs left to right
      // through the node, and against when it runs right to left.
      const vote = isReverse(sequence[j]!) ? 1 : -1
      if (
        (prevOrder === undefined || prevOrder < order) &&
        (nextOrder === undefined || order < nextOrder)
      ) {
        scores[index]! += vote
      }
      if (
        (prevOrder === undefined || prevOrder > order) &&
        (nextOrder === undefined || order > nextOrder)
      ) {
        scores[index]! -= vote
      }
    }
  }

  for (const path of paths) {
    const { sequence, indexSequence } = path
    for (let j = 0; j < indexSequence.length; j += 1) {
      if (scores[Math.abs(indexSequence[j]!)]! > 0) {
        sequence[j] = flip(sequence[j]!)
        indexSequence[j] = -indexSequence[j]!
      }
    }
  }

  state.nodes.forEach((node, index) => {
    if (scores[index]! > 0) {
      turnNode(node)
    }
  })
}

// Two nodes that paths visit one after the other, and whether on two strands
interface Joint {
  a: number
  b: number
  crossed: 0 | 1
  haplotypes: number
  reads: number
}

// sweeps over the nodes, each turning those that save changes
const ROUNDS = 20

const weigh = ({ haplotypes, reads }: Joint) => haplotypes + reads / 1e6

function jointsOf(state: LayoutState): Joint[] {
  const joints = new Map<number, Joint>()
  const count = state.nodes.length
  const add = (
    visits: readonly number[],
    part: 'haplotypes' | 'reads',
    by: number,
  ) => {
    for (let i = 1; i < visits.length; i += 1) {
      const p = visits[i - 1]!
      const q = visits[i]!
      const a = Math.min(Math.abs(p), Math.abs(q))
      const b = Math.max(Math.abs(p), Math.abs(q))
      const crossed = p < 0 === q < 0 ? 0 : 1
      if (a !== b) {
        const key = 2 * (a * count + b) + crossed
        const joint = joints.get(key) ?? {
          a,
          b,
          crossed,
          haplotypes: 0,
          reads: 0,
        }
        joint[part] += by
        joints.set(key, joint)
      }
    }
  }
  for (const { indexSequence, count } of state.tracks) {
    add(indexSequence, 'haplotypes', Math.max(count ?? 1, 1))
  }
  for (const { indexSequence } of state.reads) {
    add(indexSequence, 'reads', 1)
  }
  return [...joints.values()]
}

// Turns nodes off the reference around where paths then change strand less, each
// change being a turn in the drawing. switchNodeOrientation votes by columns that
// were given while strands were still mixed, so a run of nodes can come out of it
// facing both ways. The nodes most haplotypes pass between face one way first,
// then each node turns alone while that saves changes, and nodes no path joins to
// the reference face the way most haplotypes read them. Returns the nodes it
// turned, for turnNodes to turn back.
export function faceOneWay(state: LayoutState): Uint8Array | undefined {
  const joints = jointsOf(state)
  const count = state.nodes.length
  const parts = (turned: Uint8Array, { a, b, crossed }: Joint) =>
    (turned[a]! ^ turned[b]! ^ crossed) === 1
  const changes = (turned: Uint8Array) =>
    joints.reduce(
      (sum, joint) => (parts(turned, joint) ? sum + weigh(joint) : sum),
      0,
    )

  // trees of nodes, each with whether it faces against its parent. The
  // reference's are one tree, with node 0, which no path visits, as its root.
  const parent = Int32Array.from({ length: count }, (_, i) => i)
  const against = new Uint8Array(count)
  const onReference = new Uint8Array(count)
  for (const visit of state.tracks[0]!.indexSequence) {
    parent[Math.abs(visit)] = 0
    onReference[Math.abs(visit)] = 1
  }
  const rootOf = (node: number) => {
    let root = node
    let turned = 0
    while (parent[root] !== root) {
      turned ^= against[root]!
      root = parent[root]!
    }
    // point every node on the way at the root, so that no chain is walked twice
    let rest = turned
    for (let at = node; at !== root;) {
      const next = parent[at]!
      const own = against[at]!
      parent[at] = root
      against[at] = rest
      rest ^= own
      at = next
    }
    return { root, turned }
  }
  for (const { a, b, crossed } of joints.toSorted(
    (x, y) => weigh(y) - weigh(x),
  )) {
    const from = rootOf(a)
    const to = rootOf(b)
    if (from.root !== to.root) {
      const low = Math.min(from.root, to.root)
      const high = Math.max(from.root, to.root)
      parent[high] = low
      against[high] = from.turned ^ to.turned ^ crossed
    }
  }
  const turned = Uint8Array.from(parent, (_, node) => rootOf(node).turned)

  const joined = state.nodes.map((): Joint[] => [])
  for (const joint of joints) {
    joined[joint.a]!.push(joint)
    joined[joint.b]!.push(joint)
  }
  for (let round = 0, saved = true; saved && round < ROUNDS; round += 1) {
    saved = false
    joined.forEach((around, node) => {
      const saves = around.reduce(
        (sum, joint) =>
          parts(turned, joint) ? sum + weigh(joint) : sum - weigh(joint),
        0,
      )
      if (onReference[node] === 0 && saves > 1e-9) {
        turned[node]! ^= 1
        saved = true
      }
    })
  }

  const forwardVisits = new Float64Array(count)
  for (const { indexSequence, count: haplotypes } of state.tracks) {
    for (const visit of indexSequence) {
      const node = Math.abs(visit)
      forwardVisits[rootOf(node).root]! +=
        Math.max(haplotypes ?? 1, 1) *
        (visit > 0 === (turned[node] === 0) ? 1 : -1)
    }
  }
  turned.forEach((_, node) => {
    const { root } = rootOf(node)
    if (root !== 0 && forwardVisits[root]! < 0) {
      turned[node]! ^= 1
    }
  })

  if (changes(turned) >= changes(new Uint8Array(count)) - 1e-9) {
    return undefined
  }
  turnNodes(state, turned)
  return turned
}

// Turns the marked nodes around, and every visit to them
export function turnNodes(state: LayoutState, turned: Uint8Array): void {
  for (const { sequence, indexSequence } of [...state.tracks, ...state.reads]) {
    indexSequence.forEach((visit, i) => {
      if (turned[Math.abs(visit)] === 1) {
        sequence[i] = flip(sequence[i]!)
        indexSequence[i] = -visit
      }
    })
  }
  state.nodes.forEach((node, i) => {
    if (turned[i] === 1) {
      turnNode(node)
    }
  })
}

// A graph can store a walk in either orientation, so a haplotype can arrive
// back to front relative to the reference. Ordered that way, its nodes off the
// reference take columns counted backwards, and banded that way, one allele
// splits into a forward and a reverse band. Each haplotype but the reference is
// turned to run with it: by its progress along the reference from the first
// node they share to the last, and where that is none, by the bases it walks
// with the reference strand against those it walks against it. A walk that
// visits the reference's nodes only one way reads that way, so a tandem copy
// stepping back past its start stays forward, and a forward walk that spends
// most of the window inside an inversion keeps its flanks forward. A walk the
// reference does not settle is settled round by round by the strands the
// haplotypes settled before it walk each node, counting each `count` times;
// when no round settles one, the walk with the most bases starts at its
// lower-numbered end, and the rounds go on. A turned haplotype, the ruler
// included, has `isCompletelyReverse` flipped, so its coordinates still read
// from its stored first step.
export function orientedHaplotypes(
  state: LayoutState,
  tracks: readonly Track[],
  ref: Track,
) {
  const steps = referenceSteps(state, ref)
  const referenceStrands = new Int8Array(state.nodes.length)
  for (const visit of ref.indexSequence) {
    referenceStrands[Math.abs(visit)] ||= Math.sign(visit)
  }
  const votes = new Float64Array(state.nodes.length)
  const strandOf = (node: number) =>
    referenceStrands[node] || Math.sign(votes[node]!)
  const learn = (walk: Track) => {
    for (const visit of walk.indexSequence) {
      votes[Math.abs(visit)]! += Math.max(walk.count ?? 1, 1) * Math.sign(visit)
    }
  }
  const oriented = new Map<Track, Track>([[ref, ref]])
  const orient = (walk: Track, direction: number) => {
    const settled = direction >= 0 ? walk : turned(walk)
    oriented.set(walk, settled)
    return settled
  }
  let left = tracks.filter(walk => {
    const { agreement, bases } = strandAgreement(state, strandOf, walk)
    const progress =
      progressAlong(steps, walk.indexSequence) -
      progressAlong(steps, turned(walk).indexSequence)
    const direction =
      Math.abs(agreement) === bases ? agreement : progress || agreement
    if (walk !== ref && direction !== 0) {
      orient(walk, direction)
    }
    return !oriented.has(walk)
  })
  oriented.forEach(learn)
  while (left.length > 0) {
    const settledNow = left.flatMap(walk => {
      const { agreement } = strandAgreement(state, strandOf, walk)
      return agreement === 0 ? [] : [orient(walk, agreement)]
    })
    if (settledNow.length === 0) {
      const walk = left.reduce((a, b) => (outranks(state, b, a) ? b : a))
      settledNow.push(
        orient(
          walk,
          compareVisits(turned(walk).indexSequence, walk.indexSequence),
        ),
      )
    }
    settledNow.forEach(learn)
    left = left.filter(walk => !oriented.has(walk))
  }
  return tracks.map(track => oriented.get(track) ?? track)
}

function turned(walk: Track): Track {
  return {
    ...walk,
    sequence: walk.sequence.map(flip).reverse(),
    indexSequence: walk.indexSequence.map(visit => -visit).reverse(),
    isCompletelyReverse: walk.isCompletelyReverse !== true,
  }
}

const basesOf = (state: LayoutState, walk: Track) =>
  walk.indexSequence.reduce(
    (sum, visit) => sum + state.nodes[Math.abs(visit)]!.sequenceLength,
    0,
  )

// Whichever way each is stored, whether `a` walks more bases than `b`, or as
// many and starts lower once each starts at its lower-numbered end
function outranks(state: LayoutState, a: Track, b: Track) {
  const lowEnd = (walk: Track) => {
    const other = turned(walk).indexSequence
    return compareVisits(other, walk.indexSequence) >= 0
      ? walk.indexSequence
      : other
  }
  return (
    (basesOf(state, a) - basesOf(state, b) ||
      compareVisits(lowEnd(b), lowEnd(a))) > 0
  )
}

// The bases a walk visits on the strand `strandOf` gives each node, less those
// it visits on the other, and all it visits on nodes with a strand
function strandAgreement(
  state: LayoutState,
  strandOf: (node: number) => number,
  walk: Track,
) {
  return walk.indexSequence.reduce(
    ({ agreement, bases }, visit) => {
      const strand = strandOf(Math.abs(visit))
      const length = Math.max(state.nodes[Math.abs(visit)]!.sequenceLength, 1)
      return {
        agreement: agreement + length * strand * Math.sign(visit),
        bases: bases + length * Math.abs(strand),
      }
    },
    { agreement: 0, bases: 0 },
  )
}

// How far along the reference a walk gets from the first node it shares with
// the reference to the last. Measured between the nodes the reference visits
// once where the walk shares two, so steps inside an inversion, which run back
// along the reference, cannot mislead it; otherwise each shared node counts at
// the reference step nearest the one before, following the copy of a repeat
// the walk is on.
function progressAlong(steps: readonly number[][], visits: readonly number[]) {
  const shared = visits
    .map(visit => steps[Math.abs(visit)]!)
    .filter(options => options.length > 0)
  const once = shared.flatMap(options => (options.length === 1 ? options : []))
  return once.length > 1 ? once.at(-1)! - once[0]! : chainedProgress(shared)
}

function chainedProgress(shared: readonly (readonly number[])[]) {
  const nearest = (options: readonly number[], to: number) =>
    options.reduce((best, step) =>
      Math.abs(step - to) < Math.abs(best - to) ? step : best,
    )
  const [first, second] = shared
  const start =
    first === undefined
      ? 0
      : second === undefined
        ? first[0]!
        : nearest(first, nearest(second, first[0]!))
  const end = shared
    .slice(1)
    .reduce((step, options) => nearest(options, step), start)
  return end - start
}

// Lower node index first, then a forward visit before a reverse one
function compareVisits(a: readonly number[], b: readonly number[]) {
  const i = a.findIndex((visit, j) => visit !== b[j])
  return i === -1 ? 0 : Math.abs(a[i]!) - Math.abs(b[i]!) || b[i]! - a[i]!
}

// The steps at which `ref` visits each node index
function referenceSteps(state: LayoutState, ref: Track) {
  const steps = state.nodes.map((): number[] => [])
  ref.indexSequence.forEach((visit, step) => {
    steps[Math.abs(visit)]!.push(step)
  })
  return steps
}
