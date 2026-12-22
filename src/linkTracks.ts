import { flip, forward } from './strand.ts'

import type { InputNode, InputTrack } from './types.ts'

// A link of a graph: from the end of `source` to the start of `target`, each a
// node's name, `-name` for the node read in reverse, as in a track's `sequence`
export interface InputLink {
  source: string
  target: string
}

// A walk along links, each step a node as the walk reads it
type Trail = string[]

const holds = (names: ReadonlySet<string>, step: string) =>
  names.has(forward(step))

// One key for a link, whichever way round it is stated
function linkKey(source: string, target: string) {
  const stated = `${source}\t${target}`
  const turned = `${flip(target)}\t${flip(source)}`
  return stated < turned ? stated : turned
}

// The ways out of a step, `next` the first that may be undrawn
interface Ways {
  out: { link: number; target: string }[]
  next: number
}

const trailName = (steps: Trail) =>
  steps
    .map(step => `${step === forward(step) ? '>' : '<'}${forward(step)}`)
    .join('')

// Tracks that draw a graph which states its links and no walks, such as
// gfa-to-tabix's coarse tier, to lay out as the reads beside `reference`, a
// walk through the graph. Every link the reference does not take is drawn once.
// A track follows links not yet drawn from the reference until it is back on it
// or none is left, so an allele that does not branch is one tube. Where alleles
// branch, the way it goes is the first the links state, not a haplotype's, and
// another track draws the way left over. The tracks' ids run on from `firstId`,
// which leaves out the reference's alone unless it is stated.
// Every node off the reference that a link reaches has a track run through it,
// and one that only ends there stops at its edge, as all do at the reference.
export function linkTracks(
  nodes: readonly InputNode[],
  links: readonly InputLink[],
  reference: InputTrack,
  { firstId = reference.id + 1 }: { firstId?: number | undefined } = {},
): InputTrack[] {
  const lengths = new Map(
    nodes.map(({ name, seq, sequenceLength }) => [
      name,
      sequenceLength ?? seq?.length ?? 0,
    ]),
  )
  const lengthOf = (step: string) => {
    const length = lengths.get(forward(step))
    if (length === undefined) {
      throw new Error(`A link joins unknown node ${step}`)
    }
    return length
  }
  const onReference = new Set(reference.sequence.map(forward))
  const met = new Set(
    reference.sequence
      .slice(1)
      .map((step, i) => linkKey(reference.sequence[i]!, step)),
  )

  // the links that leave each step, read either way round
  const leaving = new Map<string, Ways>()
  const leave = (link: number, source: string, target: string) => {
    const ways = leaving.get(source)
    if (ways === undefined) {
      leaving.set(source, { out: [{ link, target }], next: 0 })
    } else {
      ways.out.push({ link, target })
    }
  }
  links.forEach(({ source, target }, link) => {
    const key = linkKey(source, target)
    if (!met.has(key)) {
      met.add(key)
      leave(link, source, target)
      leave(link, flip(target), flip(source))
    }
  })

  const drawn = new Uint8Array(links.length)
  // Draws the first link out of a step that is left, and returns where it leads
  const take = (from: string): string | undefined => {
    const ways = leaving.get(from)
    if (ways === undefined) {
      return undefined
    }
    while (drawn[ways.out[ways.next]?.link ?? -1] === 1) {
      ways.next += 1
    }
    const way = ways.out[ways.next]
    if (way !== undefined) {
      drawn[way.link] = 1
    }
    return way?.target
  }
  const follow = (from: string): Trail => {
    const trail = [from]
    for (
      let step = take(from);
      step !== undefined;
      step = holds(onReference, step) ? undefined : take(step)
    ) {
      trail.push(step)
    }
    return trail
  }
  const trails: Trail[] = []
  const followAll = (starts: Iterable<string>) => {
    for (const start of starts) {
      for (let t = follow(start); t.length > 1; t = follow(start)) {
        trails.push(t)
      }
    }
  }
  // first the trails that leave the reference, the way it reads, then what no
  // reference node reaches: from its dead ends, then round its loops
  followAll(reference.sequence)
  followAll(reference.sequence.map(flip))
  const loose = links.flatMap(({ source, target }) => [source, flip(target)])
  followAll(loose.filter(step => !leaving.has(flip(step))))
  followAll(loose)

  const runThrough = new Set(
    trails.flatMap(trail => trail.slice(1, -1).map(forward)),
  )
  // whether a trail that ends at this node is the one to run through it
  const claim = (step: string) => {
    const open = !holds(onReference, step) && !holds(runThrough, step)
    runThrough.add(forward(step))
    return open
  }
  return trails.map((sequence, i) => {
    const first = sequence[0]!
    const last = sequence.at(-1)!
    return {
      id: firstId + i,
      name: trailName(sequence),
      type: 'read',
      sourceTrackID: reference.sourceTrackID,
      sequence,
      firstNodeOffset: claim(first) ? 0 : lengthOf(first),
      finalNodeCoverLength: claim(last) ? lengthOf(last) : 0,
    }
  })
}
