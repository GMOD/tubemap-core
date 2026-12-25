// How many haplotypes a set of tracks stands for, which a band's share and a
// panel's count both read
import { parsePanSN } from './panSN.ts'

import type { InputTrack } from './types.ts'

type Counted = Pick<InputTrack, 'name' | 'count'>

// What tells a track's haplotype from another's: the sample and haplotype of
// its PanSN name, as an assembly has several contigs or pieces in one window,
// or the track itself under any other name
export const haplotypeKey = <T extends Counted>(track: T): T | string => {
  const name = parsePanSN(track.name)
  return name === undefined ? track : `${name.sample}#${name.haplotype}`
}

// The haplotypes a track stands for: one with no count, and never fewer
export const haplotypesOf = ({ count }: Counted) => Math.max(count ?? 1, 1)

// The haplotypes a track is in its own sample's panel. The others a
// deduplicated walk stands for are other samples', so a named one is one
export const haplotypesOfSample = (track: Counted) =>
  parsePanSN(track.name) === undefined ? haplotypesOf(track) : 1

// The haplotypes `tracks` stand for, one of several tracks counted once, by the
// largest `count` among them, as graph-fold counts them
export const haplotypesIn = (tracks: Iterable<Counted>) =>
  sumByHaplotype(tracks, haplotypesOf)

export function sumByHaplotype<T extends Counted>(
  tracks: Iterable<T>,
  standsFor: (track: T) => number,
): number {
  const largest = new Map<T | string, number>()
  for (const track of tracks) {
    const key = haplotypeKey(track)
    largest.set(key, Math.max(largest.get(key) ?? 0, standsFor(track)))
  }
  return [...largest.values()].reduce((sum, count) => sum + count, 0)
}

// The reference that keeps a lane of its own beside bands: the track the ruler
// takes coordinates from, or else track 0
export function laneReference<T extends Counted>({
  tracks,
  trackForRuler,
}: {
  tracks: readonly T[]
  trackForRuler: string | undefined
}): T {
  const ruler =
    trackForRuler === undefined
      ? undefined
      : tracks.find(track => track.name === trackForRuler)
  return ruler ?? tracks[0]!
}

// Every track but the reference, and last the reference again for the
// haplotypes identical to it through the window, which a deduplicated reference
// walk stands for too
export function besideReference<T extends Counted>(
  tracks: readonly T[],
  reference: T,
): T[] {
  const identical = haplotypesOf(reference) - 1
  return [
    ...tracks.filter(track => track !== reference),
    ...(identical > 0 ? [{ ...reference, count: identical }] : []),
  ]
}
