// Moves columns so that haplotypes read forward wherever the graph lets them.
// generateNodeOrder places one haplotype after another and leaves a node where
// the first one put it, so a later one can step back across the map to a node
// that could as well lie ahead.
import { MinHeap } from './minHeap.ts'
import { minOf } from './minMax.ts'
import { compactOrders } from './nodeOrder.ts'

import type { LayoutState } from './state.ts'
import type { Track } from './types.ts'

// Two nodes that haplotypes or reads visit one after the other on one strand,
// so that `from` belongs left of `to`. A run through an inversion reads right to
// left, and so states the same steps as one that runs forward
interface Step {
  from: number
  to: number
  reference: boolean
  haplotypes: number
  reads: number
}

const ROUNDS = 8

function stepsOf(state: LayoutState) {
  const steps = new Map<number, Step>()
  // the nodes a turn joins, which want one column
  const turns = new Map<number, Step>()
  const count = state.nodes.length
  const add = (
    visits: readonly number[],
    part: 'haplotypes' | 'reads',
    weight: number,
    reference: boolean,
  ) => {
    for (let i = 1; i < visits.length; i += 1) {
      const before = visits[i - 1]!
      const after = visits[i]!
      const [from, to] =
        before < 0 ? [Math.abs(after), -before] : [before, Math.abs(after)]
      if (from !== to) {
        const joined = before < 0 === after < 0 ? steps : turns
        const key = from * count + to
        const step = joined.get(key) ?? {
          from,
          to,
          reference: false,
          haplotypes: 0,
          reads: 0,
        }
        step[part] += weight
        step.reference ||= reference
        joined.set(key, step)
      }
    }
  }
  state.tracks.forEach(({ indexSequence, count: haplotypes }, i) => {
    add(indexSequence, 'haplotypes', Math.max(haplotypes ?? 1, 1), i === 0)
  })
  for (const { indexSequence } of state.reads) {
    add(indexSequence, 'reads', 1, false)
  }
  return { steps: [...steps.values()], turns: [...turns.values()] }
}

// Whether kept steps lead from one node to another, by none past the `furthest`
// column, from which none leads back. `seen` marks each node with the search that
// met it last.
function leads(
  after: readonly (readonly Step[])[],
  orders: readonly number[],
  [from, target]: readonly [number, number],
  furthest: number,
  { seen, search }: { seen: Int32Array; search: number },
) {
  const stack = [from]
  seen[from] = search
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (node === target) {
      return true
    }
    for (const { to } of after[node]!) {
      if (seen[to] !== search && orders[to]! <= furthest) {
        seen[to] = search
        stack.push(to)
      }
    }
  }
  return false
}

// How many times the haplotypes turn around in these columns, each counting for
// its `count` and a read for next to nothing: once between two visits on different strands where the columns let
// them, and twice more where a step goes against the way its nodes are read
export function turnsDrawn({ tracks, reads, nodeOrders }: LayoutState): number {
  const turnsOf = ({ indexSequence }: Track) => {
    let turns = 0
    for (let i = 1; i < indexSequence.length; i += 1) {
      const before = indexSequence[i - 1]!
      const after = indexSequence[i]!
      const step = nodeOrders[Math.abs(after)]! - nodeOrders[Math.abs(before)]!
      turns +=
        step === 0
          ? before > 0 === after > 0
            ? 2
            : 1
          : Number(before > 0 !== step > 0) + Number(after > 0 !== step > 0)
    }
    return turns
  }
  return (
    tracks.reduce(
      (sum, track) => sum + turnsOf(track) * Math.max(track.count ?? 1, 1),
      0,
    ) +
    reads.reduce((sum, read) => sum + turnsOf(read), 0) / 1e6
  )
}

export function stepForward(state: LayoutState): void {
  const orders = state.nodeOrders as number[]
  const { steps, turns } = stepsOf(state)
  const placed = steps.filter(
    ({ from, to }) => orders[from]! >= 0 && orders[to]! >= 0,
  )
  const back = placed.filter(({ from, to }) => orders[from]! >= orders[to]!)
  if (back.length === 0) {
    return
  }
  const after: Step[][] = orders.map(() => [])
  const before: Step[][] = orders.map(() => [])
  const keep = (step: Step) => {
    after[step.from]!.push(step)
    before[step.to]!.push(step)
  }
  placed.filter(({ from, to }) => orders[from]! < orders[to]!).forEach(keep)
  const seen = new Int32Array(orders.length)
  let search = 0
  let furthest = -1
  let righted = 0
  for (const step of back.sort(
    (a, b) =>
      Number(b.reference) - Number(a.reference) ||
      b.haplotypes - a.haplotypes ||
      b.reads - a.reads ||
      a.from - b.from ||
      a.to - b.to,
  )) {
    search += 1
    const reach = Math.max(orders[step.from]!, furthest)
    if (!leads(after, orders, [step.to, step.from], reach, { seen, search })) {
      keep(step)
      furthest = reach
      righted += 1
    }
  }
  if (righted === 0) {
    return
  }

  // each node to the right of all that lead to it, and no further left than it was
  const waiting = before.map(steps => steps.length)
  const sorted: number[] = []
  const ready = new MinHeap<number>(node => orders[node]!)
  orders.forEach((order, node) => {
    if (order >= 0 && waiting[node] === 0) {
      ready.push(node)
    }
  })
  for (let node = ready.pop(); node !== undefined; node = ready.pop()) {
    sorted.push(node)
    for (const { from } of before[node]!) {
      orders[node] = Math.max(orders[node]!, orders[from]! + 1)
    }
    for (const { to } of after[node]!) {
      waiting[to]! -= 1
      if (waiting[to] === 0) {
        ready.push(to)
      }
    }
  }

  // then back to the nodes it is joined to, as far as those that it follows let it
  const turned: Step[][] = orders.map(() => [])
  for (const turn of turns) {
    turned[turn.from]!.push(turn)
    turned[turn.to]!.push(turn)
  }
  const weigh = ({ haplotypes, reads }: Step) => haplotypes + reads / 1e6
  const settle = (node: number) => {
    const least = before[node]!.reduce(
      (most, { from }) => Math.max(most, orders[from]! + 1),
      -Infinity,
    )
    const most = after[node]!.reduce(
      (fewest, { to }) => Math.min(fewest, orders[to]! - 1),
      Infinity,
    )
    const wanted = [
      ...before[node]!.map(s => ({ at: orders[s.from]! + 1, by: weigh(s) })),
      ...after[node]!.map(s => ({ at: orders[s.to]! - 1, by: weigh(s) })),
      ...turned[node]!.map(s => ({
        at: orders[s.from === node ? s.to : s.from]!,
        by: weigh(s),
      })),
    ].sort((a, b) => a.at - b.at)
    const half = wanted.reduce((sum, { by }) => sum + by, 0) / 2
    let sum = 0
    const middle = wanted.find(({ by }) => {
      sum += by
      return sum >= half
    })
    const to = Math.min(Math.max(middle?.at ?? orders[node]!, least), most)
    const moved = to !== orders[node]
    orders[node] = to
    return moved
  }
  for (let round = 0; round < ROUNDS; round += 1) {
    const forward = sorted.map(settle).includes(true)
    const backward = sorted.toReversed().map(settle).includes(true)
    if (!forward && !backward) {
      break
    }
  }
  const least = minOf(sorted.map(node => orders[node]!))
  sorted.forEach(node => {
    orders[node]! -= least
  })
  state.nodeOrders = compactOrders(orders)
  state.nodes.forEach((node, i) => {
    node.order = state.nodeOrders[i]!
  })
}
