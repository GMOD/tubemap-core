// Which haplotypes and reads a panel or a read filter keeps
import { groupBy } from './groupBy.ts'
import {
  besideReference,
  haplotypesIn,
  haplotypesOfSample,
  laneReference,
  sumByHaplotype,
} from './haplotypes.ts'
import { parsePanSN, walkOrigin } from './panSN.ts'
import {
  BOUNDS,
  READ_NUMBER_FIELDS,
  tubeMapHostOf,
  tubeMapSpecOf,
} from './readSpec.ts'

import type {
  Bound,
  ReadFacetField,
  ReadFlagField,
  ReadNumberField,
  ReadTextField,
} from './readSpec.ts'
import type {
  Facet,
  PlacementHost,
  ReadFacet,
  ReadPredicate,
  SampleFacet,
  TubeMapSpec,
  WalkFacet,
} from './spec.ts'
import type { TopologyTrack, TubeMapTopology } from './state.ts'

// The spec's read predicates and the host's focus, which every panel applies
interface ReadFilter {
  predicates: readonly ReadPredicate[]
  focus: ReadonlySet<string> | null
}

export function readFilter(
  spec: Pick<TubeMapSpec, 'reads'>,
  host: Pick<PlacementHost, 'focusReadNames'>,
): ReadFilter {
  return {
    predicates: spec.reads?.filter ?? [],
    focus: host.focusReadNames ? new Set(host.focusReadNames) : null,
  }
}

const WITHIN: Record<Bound, (value: number, bound: number) => boolean> = {
  gte: (value, bound) => value >= bound,
  gt: (value, bound) => value > bound,
  lte: (value, bound) => value <= bound,
  lt: (value, bound) => value < bound,
}

const stated = (read: TopologyTrack, field: ReadTextField | ReadFlagField) =>
  field === 'is_reverse' ? (read.is_reverse ?? false) : (read[field] ?? null)

const holds = (values: readonly (string | boolean | null)[], value: unknown) =>
  values.some(member => member === value)

const isOnNumber = (
  predicate: ReadPredicate,
): predicate is Extract<ReadPredicate, { field: ReadNumberField }> =>
  READ_NUMBER_FIELDS.some(field => field === predicate.field)

function meets(read: TopologyTrack, predicate: ReadPredicate) {
  if (isOnNumber(predicate)) {
    const value = read[predicate.field] ?? 0
    return BOUNDS.every(bound => {
      const limit = predicate[bound]
      return limit === undefined || WITHIN[bound](value, limit)
    })
  }
  const { field, equal, oneOf, noneOf } = predicate
  const value = stated(read, field)
  return oneOf
    ? holds(oneOf, value)
    : noneOf
      ? !holds(noneOf, value)
      : value === equal
}

export function selectReads(
  topology: TubeMapTopology,
  { predicates, focus }: ReadFilter,
  panel: Facet | undefined,
): readonly TopologyTrack[] {
  return topology.reads.filter(
    read =>
      predicates.every(predicate => meets(read, predicate)) &&
      (focus === null || (read.name !== undefined && focus.has(read.name))) &&
      (panel === undefined || facetHoldsRead(panel, read)),
  )
}

// Whether a panel of `facet` draws this read when the read filters keep it
export function facetHoldsRead(
  facet: Facet,
  read: Pick<TopologyTrack, ReadFacetField>,
): boolean {
  return facet.field === 'sample' || facet.field === 'walk'
    ? 'reads' in facet
    : (read[facet.field] ?? null) === facet.key
}

// What every haplotype panel keeps: track 0, which the topology straightened,
// and the track carrying the ruler's coordinates, when that is another
function references(topology: TubeMapTopology): Set<TopologyTrack> {
  return new Set(
    topology.tracks.filter(
      (track, i) =>
        i === 0 ||
        (topology.trackForRuler !== undefined &&
          track.name === topology.trackForRuler),
    ),
  )
}

// Whether a panel draws every haplotype, as a view with no facet does. A sample's
// panel does not, though its haplotypes be all there are beside the reference:
// those that share the reference's walk are not of that sample
export const holdsEveryHaplotype = (facet: Facet | undefined) =>
  facet === undefined ||
  (facet.field !== 'sample' && !(facet.field === 'walk' && 'reads' in facet))

export function selectTracks(
  topology: TubeMapTopology,
  facet: Facet | undefined,
): readonly TopologyTrack[] {
  if (facet === undefined || holdsEveryHaplotype(facet)) {
    return topology.tracks
  }
  const kept = references(topology)
  return topology.tracks.filter(
    track =>
      kept.has(track) ||
      (facet.field === 'sample' &&
        !('reads' in facet) &&
        sampleOf(track) === facet.key),
  )
}

function sampleOf(track: TopologyTrack): string | null {
  return parsePanSN(track.name)?.sample ?? null
}

// The haplotypes a panel draws beside the reference, counted as its bands are.
// One that draws every haplotype has those identical to the reference among
// them, and a sample's has the sample's own alone
export function haplotypeCount(
  topology: TubeMapTopology,
  facet: Facet | undefined,
): number {
  if (holdsEveryHaplotype(facet)) {
    return haplotypesIn(
      besideReference(topology.tracks, laneReference(topology)),
    )
  }
  const kept = references(topology)
  return sumByHaplotype(
    selectTracks(topology, facet).filter(track => !kept.has(track)),
    haplotypesOfSample,
  )
}

// A facet and the haplotypes and reads it draws
export interface FacetSubset<F extends Facet = Facet> {
  facet: F
  tracks: readonly TopologyTrack[]
  reads: readonly TopologyTrack[]
}

// Group `items` by key: in sort order, the null key last
function sortedGroups<T>(
  items: readonly T[],
  keyOf: (item: T) => string | null,
): [string | null, T[]][] {
  return [...groupBy(items, keyOf)].sort(([a], [b]) =>
    a === null || b === null
      ? Number(a === null) - Number(b === null)
      : a.localeCompare(b, undefined, { numeric: true }),
  )
}

// Split the reads `spec` and `host` keep by their `field`: one subset per
// value, in sort order with the reads lacking one last, and none left empty.
// Every subset keeps every haplotype.
export function facetReads(
  topology: TubeMapTopology,
  field: ReadFacetField,
  spec: Pick<TubeMapSpec, 'reads'> = {},
  host: Pick<PlacementHost, 'focusReadNames'> = {},
): FacetSubset<ReadFacet>[] {
  tubeMapSpecOf(spec)
  tubeMapHostOf(host)
  return sortedGroups(
    selectReads(topology, readFilter(spec, host), undefined),
    read => read[field] ?? null,
  ).map(([key, reads]) => ({
    facet: { field, key },
    tracks: topology.tracks,
    reads,
  }))
}

// Split the haplotypes beside the reference by the sample in their PanSN
// names: one subset per sample, in sort order, then one for the haplotypes
// with no PanSN name, each holding the reference too and no reads. The reads
// `spec` and `host` keep, when any, go in a last subset with the reference
// alone. No haplotype beside the reference leaves nothing to split.
export function facetSamples(
  topology: TubeMapTopology,
  spec: Pick<TubeMapSpec, 'reads'> = {},
  host: Pick<PlacementHost, 'focusReadNames'> = {},
): FacetSubset<SampleFacet>[] {
  tubeMapSpecOf(spec)
  tubeMapHostOf(host)
  const kept = references(topology)
  const samples = sortedGroups(
    topology.tracks.filter(track => !kept.has(track)),
    sampleOf,
  )
  if (samples.length === 0) {
    return []
  }
  const ofSample = samples.map(([key]) => {
    const facet: SampleFacet = { field: 'sample', key }
    return { facet, tracks: selectTracks(topology, facet), reads: [] }
  })
  const facet: SampleFacet = { field: 'sample', reads: true }
  const reads = selectReads(topology, readFilter(spec, host), facet)
  return reads.length === 0
    ? ofSample
    : [...ofSample, { facet, tracks: selectTracks(topology, facet), reads }]
}

// The walks lifted names lift, as bandage-core's resolver reads
// `walks[].name`. Names compare by walkOrigin, so a name lifts every piece of
// its walk; a name that is no walk's lifts the one walk whose name begins with
// it up to a `#`, and one that begins several walks, or none, lifts nothing and
// is returned as unmatched. `walks` lists each lifted walk once, in the order
// named, and `lifted` the names of their pieces.
export function liftedWalkNames(
  names: readonly string[],
  walkNames: readonly string[],
) {
  const pieces = groupBy([...new Set(walkNames)], walkOrigin)
  const origins = [...pieces.keys()]
  const resolved = names.map(name => {
    const own = walkOrigin(name)
    const begun = origins.filter(origin => origin.startsWith(`${name}#`))
    return pieces.has(own) ? own : begun.length === 1 ? begun[0] : undefined
  })
  const walks = [
    ...new Set(resolved.flatMap(walk => (walk === undefined ? [] : [walk]))),
  ]
  return {
    walks,
    lifted: walks.flatMap(walk => pieces.get(walk) ?? []),
    unmatched: names.filter((_, i) => resolved[i] === undefined),
  }
}

// One panel per walk `spec.walks` lifts among the topology's tracks, in the
// order it names them, each holding every haplotype and no reads, once it
// lifts two or more, as bandage-core's figure facets. The reads `spec` and `host` keep, when any, go
// in a last subset with the reference alone. Fewer lifted walks leave nothing
// to split.
export function facetWalks(
  topology: TubeMapTopology,
  spec: Pick<TubeMapSpec, 'reads' | 'walks'> = {},
  host: Pick<PlacementHost, 'focusReadNames'> = {},
): FacetSubset<WalkFacet>[] {
  tubeMapSpecOf(spec)
  tubeMapHostOf(host)
  const { walks } = liftedWalkNames(
    (spec.walks ?? []).map(walk => walk.name),
    topology.tracks.flatMap(track =>
      track.name === undefined ? [] : [track.name],
    ),
  )
  const keys = walks.length > 1 ? walks : []
  const ofWalk = keys.map(key => ({
    facet: { field: 'walk', key } satisfies WalkFacet,
    tracks: topology.tracks,
    reads: [],
  }))
  const facet: WalkFacet = { field: 'walk', reads: true }
  const reads =
    keys.length === 0
      ? []
      : selectReads(topology, readFilter(spec, host), facet)
  return reads.length === 0
    ? ofWalk
    : [...ofWalk, { facet, tracks: selectTracks(topology, facet), reads }]
}
