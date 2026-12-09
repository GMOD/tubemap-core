// The tube map layout, from input nodes and tracks to drawable shapes. Ported
// from the original sequenceTubeMap JS, where it shared one module with the d3
// drawing. It runs in two phases, each on a fresh LayoutState: layoutTopology
// merges, orders, orients and sizes the nodes and fixes their x, and
// placeTubeMap stacks a chosen set of tracks and reads on that topology.
import { groupBy } from './groupBy.ts'
import { MinHeap } from './minHeap.ts'
import { parsePanSN, walkOrigin } from './panSN.ts'
import { unreadInput } from './readInputs.ts'
import { BOUNDS, tubeMapHostOf, tubeMapSpecOf } from './readSpec.ts'

import type {
  Bound,
  FacetField,
  ReadFacetField,
  ReadFlagField,
  ReadNumberField,
  ReadTextField,
  Stat,
} from './readSpec.ts'
import type {
  HaplotypeShare,
  ImageBounds,
  InputNode,
  InputTrack,
  LayoutNode,
  Mismatch,
  Node,
  ReadSequenceEntry,
  Segment,
  Track,
  TrackShapes,
  TrackType,
} from './types.ts'

// Node and Track declare some fields that not every entry gets: layout places
// only the nodes a track or read reaches, and a normal read has no width until
// assignReadsToNodes.
type MaybeUnset<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>
type MaybeUnplacedNode = MaybeUnset<LayoutNode, 'x' | 'y'>

// The fields of a placed track a renderer colors it by. Shapes carry only the
// track's id, so a renderer can recolor without laying out again.
export interface ColorableTrack {
  id: number
  sourceTrackID: number
  type?: TrackType
  name?: string
  mapping_quality?: number
  is_reverse?: boolean
  haplotypeShare?: HaplotypeShare
}

// A step over the graph before layout. `merge` joins chains of nodes with no
// branch between them; `unstrand` drops strand from every band, so (+A→+B)
// and (-B→-A) band together. A fold is graph-fold's, which a host runs on the
// graph before it reaches this layout, so it is no step here.
export type TubeMapStep = { type: 'merge' } | { type: 'unstrand' }

// A part's tracks: the haplotype tubes, or the reads
export type Part = 'tubes' | 'reads'

// A linear scale through zero: `domain[1]` maps to `range[1]`
export type ZeroAnchored = readonly [0, number]

export interface LinearScale {
  type: 'linear'
  domain?: ZeroAnchored
  range?: ZeroAnchored
}

export interface LinearEnds {
  type?: 'linear'
  domain: ZeroAnchored
  range: ZeroAnchored
}

// ggplot2's `width` aesthetic: a node is a box as long as its sequence, its
// scale named as bandage-core's graph grammar names a tube map's. By a log
// scale, the default, log2 of the length in characters; by an identity scale,
// Vega-Lite's length as the drawn value, a base per character at the host's
// `charWidth`, so a label's letters sit over their bases; by a linear scale,
// `domain[1]` bases to `range[1]` px (unset, 100 bases a character), a
// character narrower; by a value, that many px for every node.
export type NodeWidth =
  | { field?: 'length'; scale?: { type?: 'log' } }
  | { field?: 'length'; scale: { type: 'identity' } }
  | { field?: 'length'; scale: LinearScale | LinearEnds }
  | { value: number }

// A haplotype tube's width. By a value, every tube that wide, counts unread.
// By `count`, the haplotypes a track stands for, under a log scale,
// sequenceTubeMap's (ln n + 1) × 4 px, and `invalid` px (15) for a tube with
// no count. Where each tube has a count and none is above 1 they are vg's
// placeholders, which count nothing, and every tube draws `invalid`, as
// sequenceTubeMap draws them. Under a linear scale, `domain[1]` haplotypes to
// `range[1]` px (unset, 15 px a haplotype), so widths compare as counts.
export type TubeWidth =
  | { value: number }
  | { field?: 'count'; scale?: { type?: 'log'; invalid?: number } }
  | { field?: 'count'; scale: LinearScale }

type AtLeastOne<T> = { [K in keyof T]: Pick<T, K> & Partial<T> }[keyof T]

// A read kept by every predicate draws. Vega-Lite's field predicates: bounds
// on a number, where an unset value counts as 0, and `equal` or `oneOf` on
// text, where an unset value is null, or on a flag, where it is false.
export type ReadPredicate =
  | ({ field: ReadNumberField } & AtLeastOne<Record<Bound, number>>)
  | { field: ReadTextField; equal: string | null }
  | { field: ReadTextField; oneOf: readonly (string | null)[] }
  | { field: ReadFlagField; equal: boolean }
  | { field: ReadFlagField; oneOf: readonly boolean[] }

// A lifted walk, as bandage-core's grammar names one; liftedWalkNames resolves
// the name
export interface LiftedWalk {
  name: string
}

// How a tube map draws, as a grammar of graphics: bandage-core's
// agent-docs/graph-grammar.md, the words GraphGenomeViewer, panbandage,
// pantubemap, ggbandage and ggtubemap share. layoutTopology reads
// `transform`, `nodes`, `tubes`, and `reads.show` and `reads.stat`
// (topologySpec); placement reads `reads.filter` and `facet`. Haplotypes draw
// first and the reads stack under them.
export interface TubeMapSpec {
  // where an editor finds a JSON Schema for the spec; carried, unread here
  $schema?: string | undefined
  // run in order; unset is none
  transform?: readonly TubeMapStep[] | undefined
  nodes?:
    | { encoding?: { width?: NodeWidth | undefined } | undefined }
    | undefined
  // banded haplotypes leave the reference its own lane
  tubes?:
    | {
        stat?: Stat | undefined
        encoding?: { strokeWidth?: TubeWidth | undefined } | undefined
      }
    | undefined
  reads?:
    | {
        show?: boolean | undefined
        stat?: Stat | undefined
        filter?: readonly ReadPredicate[] | undefined
      }
    | undefined
  // the lifted walks, which a `walk` facet gives a panel each
  walks?: readonly LiftedWalk[] | undefined
  // one panel per value of this field, stacked
  facet?: { field: FacetField } | undefined
}

// What a host measures for the topology, beside the spec: its label font's
// character width, in px, which sizes nodes under an identity width
export interface TopologyHost {
  charWidth?: number | undefined
}

// One panel's subset. A read facet keeps every haplotype and the reads whose
// `field` is `key`, or that lack one when `key` is null. A sample facet keeps
// the reference and no reads, plus the haplotypes of sample `key`, or those
// with no PanSN sample when `key` is null; its `reads` panel keeps the
// reference and the reads.
export interface ReadFacet {
  field: ReadFacetField
  key: string | null
}
export type SampleFacet =
  | { field: 'sample'; key: string | null }
  | { field: 'sample'; reads: true }
// A walk facet keeps every haplotype and no reads, and its host draws walk
// `key`, a walk liftedWalkNames returns, lifted over the rest; its `reads`
// panel keeps the reference and the reads.
export type WalkFacet =
  | { field: 'walk'; key: string }
  | { field: 'walk'; reads: true }
export type Facet = ReadFacet | SampleFacet | WalkFacet

// What a host decides for a placement, beside the spec: the reads its user
// picked to show alone, and the one panel to place
export interface PlacementHost {
  focusReadNames?: readonly string[] | null | undefined
  panel?: Facet | undefined
}

export type LayoutHost = TopologyHost & Omit<PlacementHost, 'panel'>

export type BandUnit = 'read' | 'haplotype'

// A band's count of contributing reads or haplotypes and its label, keyed by
// the band's synthetic track id, unique across parts
export interface BandMeta {
  count: number
  label: string
}

// What a part drew as bands, how many reads or haplotypes it banded (counting
// a deduplicated walk `count` times), and whether any band runs reverse-strand
export interface Banding {
  unit: BandUnit
  total: number
  reverse: boolean
}

// Each part that drew bands
export type Bandings = Partial<Record<Part, Banding>>

export interface TubeMapLayout {
  /**
   * What to draw: `rectangles` (straight tube segments), `curves` (tubes
   * changing lane between nodes), `corners` and `verticalRectangles`
   * (inversions). Each shape has coordinates and its track's `id`
   */
  shapes: TrackShapes
  /**
   * Every node given, indexed from 1, with a hole at 0. One a visible track or
   * a read reaches is placed, with `order` 0 or more, `x`, `y`, `pixelWidth`,
   * `contentHeight` and the `tracks` through it; any other has `order` -1
   *
   * A signed index is an oriented visit, and 0 has no sign
   */
  nodes: LayoutNode[]
  /**
   * The haplotype tracks and placed reads, each with its `path` and `width`. A
   * shape's `id` matches its track's `id`
   *
   * Sorted by where each first meets the others, which is the order their
   * shapes were made in
   */
  tracks: Track[]
  /**
   * The placed reads alone. A part drawn with `stat: 'band'` puts its bands
   * here instead, the haplotypes' before the reads or their bands
   */
  reads: Track[]
  /**
   * `{ minX, maxX, minY, maxY }` around everything drawn; size the SVG
   * `viewBox` from it
   */
  bounds: ImageBounds
  /** Node name to index in `nodes` */
  nodeMap: ReadonlyMap<string, number>
  /** The count of horizontal order slots */
  maxOrder: number
  /** The name of the track a ruler takes coordinates from */
  trackForRuler: string | undefined
  /**
   * The `Banding` of each part drawn with `stat: 'band'`; empty when no part
   * bands
   */
  banded: Bandings
  /** The label of every band; empty when no part bands */
  bandMeta: Map<number, BandMeta>
}

// A node before placement gives it a y and the reads through it
export type TopologyNode = Omit<
  LayoutNode,
  'y' | 'contentHeight' | 'incomingReads' | 'outgoingReads' | 'internalReads'
>

// A haplotype or read before placement gives it a width and lanes
export type TopologyTrack = Omit<Track, 'path' | 'width'>

// The parts of a spec a topology fixes. Stats and tube widths leave node
// order alone, but the topology measures x from placing every track and read
// under them.
export type TopologySpec = Pick<
  TubeMapSpec,
  'transform' | 'nodes' | 'tubes'
> & {
  reads?: Pick<NonNullable<TubeMapSpec['reads']>, 'show' | 'stat'> | undefined
}

// The parts of `spec` layoutTopology reads, so a host can key a cache of
// topologies on them
export function topologySpec(spec: TubeMapSpec): TopologySpec {
  const { transform, nodes, tubes, reads } = spec
  const kept: TopologySpec = { transform, nodes, tubes }
  if (reads?.show !== undefined || reads?.stat !== undefined) {
    kept.reads = { show: reads.show, stat: reads.stat }
  }
  return kept
}

// What every placement of one input shares: the merged, ordered and oriented
// nodes with their widths and x positions, and the oriented haplotypes and
// reads. A placement reads it and never changes it.
export interface TubeMapTopology {
  spec: TopologySpec
  host: TopologyHost
  // 1-indexed with a hole at 0, like TubeMapLayout.nodes. A node no track or
  // read reaches has order UNREACHABLE_ORDER and no x.
  nodes: readonly TopologyNode[]
  // the visible haplotypes, track 0 read left to right
  tracks: readonly TopologyTrack[]
  // every primary alignment that shares a node with a track, or with a read
  // kept here, unfiltered
  reads: readonly TopologyTrack[]
  nodeMap: ReadonlyMap<string, number>
  maxOrder: number
  trackForRuler: string | undefined
}

// sequenceTubeMap's character width. Nodes by a log or linear scale or a
// value always measure their outline padding by it and ignore `charWidth`.
export const DEFAULT_CHAR_WIDTH = 8.401

type NodeSizing =
  | { by: 'character'; charWidth: number }
  | { by: 'linear'; basesPerPixel: number }
  | { by: 'log' }
  | { by: 'value'; px: number }

type TubeSizing =
  | { by: 'value'; px: number }
  | { by: 'log'; invalid: number }
  | { by: 'linear'; pxPerHaplotype: number }

interface LayoutConfig {
  merge: boolean
  unstrand: boolean
  showReads: boolean
  stats: Record<Part, Stat>
  nodeWidth: NodeSizing
  tubeWidth: TubeSizing
}

export const TUBE_WIDTH = 15

export const LINEAR_BASES_PER_CHARACTER = 100

interface NodeWidthScale {
  type?: 'log' | 'identity' | 'linear'
  domain?: ZeroAnchored
  range?: ZeroAnchored
}

function scaledNodeSizing(
  { type, domain, range }: NodeWidthScale,
  charWidth: number,
): NodeSizing {
  return type === 'linear' ||
    (type === undefined && (domain !== undefined || range !== undefined))
    ? {
        by: 'linear',
        basesPerPixel:
          (domain ?? [0, LINEAR_BASES_PER_CHARACTER])[1] /
          (range ?? [0, DEFAULT_CHAR_WIDTH])[1],
      }
    : type === 'identity'
      ? { by: 'character', charWidth }
      : { by: 'log' }
}

function nodeSizing(width: NodeWidth, charWidth: number): NodeSizing {
  return 'value' in width
    ? { by: 'value', px: width.value }
    : scaledNodeSizing(width.scale ?? {}, charWidth)
}

function tubeSizing(width: TubeWidth): TubeSizing {
  if ('value' in width) {
    return { by: 'value', px: width.value }
  }
  const scale = width.scale
  if (scale?.type === 'linear') {
    const domain = scale.domain ?? [0, 1]
    const range = scale.range ?? [0, TUBE_WIDTH]
    return { by: 'linear', pxPerHaplotype: range[1] / domain[1] }
  }
  return { by: 'log', invalid: scale?.invalid ?? TUBE_WIDTH }
}

function configFrom(spec: TopologySpec, host: TopologyHost): LayoutConfig {
  const steps = spec.transform ?? []
  return {
    merge: steps.some(step => step.type === 'merge'),
    unstrand: steps.some(step => step.type === 'unstrand'),
    showReads: spec.reads?.show ?? true,
    stats: {
      tubes: spec.tubes?.stat ?? 'identity',
      reads: spec.reads?.stat ?? 'identity',
    },
    nodeWidth: nodeSizing(
      spec.nodes?.encoding?.width ?? {},
      host.charWidth ?? DEFAULT_CHAR_WIDTH,
    ),
    tubeWidth: tubeSizing(
      spec.tubes?.encoding?.strokeWidth ?? { field: 'count' },
    ),
  }
}

// One track's segment in an order slot, and where its lane would ideally go
interface SegmentAssignment {
  trackID: number
  segmentID: number
  idealLane?: number | undefined
  idealY?: number | null | undefined
}

// The segments of one order slot that visit one node, or a single segment
// passing or turning in a gap when `node` is null
interface NodeAssignment {
  node: number | null
  tracks: SegmentAssignment[]
  idealLane?: number | undefined
}

function emptyTrackShapes(): TrackShapes {
  return {
    rectangles: [],
    curves: [],
    corners: [],
    verticalRectangles: [],
  }
}

// The working state of one topology or placement, shared by its passes.
interface LayoutState {
  config: LayoutConfig
  // Sparse like TubeMapLayout.nodes, but forEach, map and sort skip the hole
  // and noUncheckedIndexedAccess already types indexed reads as possibly
  // undefined, so only for...of would ever see it.
  nodes: LayoutNode[]
  // Each track's `path` lists the Segments to draw, in order along the path.
  tracks: Track[]
  // Reads have a `path` too, but stack vertically by a different system.
  reads: Track[]
  nodeMap: ReadonlyMap<string, number>
  nodesPerOrder: number[][]
  // generateNodeOrder's scratch, by node index; undefined until assigned.
  nodeOrders: (number | undefined)[]
  // Lane assignments for tracks (not reads), one list per order slot.
  assignments: NodeAssignment[][]
  extraLeft: number[]
  extraRight: number[]
  // horizontal order of the rightmost node
  maxOrder: number
  shapes: TrackShapes
  trackForRuler: string | undefined
  bandMeta: Map<number, BandMeta>
}

function emptyState(config: LayoutConfig): LayoutState {
  return {
    config,
    nodes: [],
    tracks: [],
    reads: [],
    nodeMap: new Map(),
    nodesPerOrder: [],
    nodeOrders: [],
    assignments: [],
    extraLeft: [],
    extraRight: [],
    maxOrder: -1,
    shapes: emptyTrackShapes(),
    trackForRuler: undefined,
    bandMeta: new Map(),
  }
}

// placeTubeMap(layoutTopology(...), spec). Undefined when nothing visible is
// left to draw.
export function layoutTubeMap(
  inputNodes: readonly InputNode[],
  inputTracks: readonly InputTrack[],
  inputReads: readonly InputTrack[] = [],
  spec: TubeMapSpec = {},
  host: LayoutHost = {},
): TubeMapLayout | undefined {
  const topology = layoutTopology(
    inputNodes,
    inputTracks,
    inputReads,
    spec,
    host,
  )
  return topology && placeTubeMap(topology, spec, host)
}

type BusiestEdges = Partial<Record<Part, number | undefined>>

interface Placement {
  layout: TubeMapLayout
  busiest: BusiestEdges
}

// Each topology's placement of every track and read, which fixed its x and
// its band widths' scale
const measurements = new WeakMap<TubeMapTopology, Placement>()

// Merge, order and orient the nodes under the visible `inputTracks` and,
// unless `reads.show` is false, every primary alignment in `inputReads`, then size them and
// fix their x positions. Undefined when nothing visible is left to draw.
// Neither input is modified. Track 0 is the reference the layout straightens.
// The x gaps between order slots make room for the tracks' turns and slopes,
// so the topology takes its x positions from placing every track and read.
export function layoutTopology(
  inputNodes: readonly InputNode[],
  inputTracks: readonly InputTrack[],
  inputReads: readonly InputTrack[] = [],
  spec: TubeMapSpec = {},
  host: TopologyHost = {},
): TubeMapTopology | undefined {
  tubeMapSpecOf(spec)
  tubeMapHostOf(host)
  const topology = arrangeTopology(
    inputNodes,
    inputTracks,
    inputReads,
    topologySpec(spec),
    { charWidth: host.charWidth },
  )
  if (topology === undefined) {
    return undefined
  }
  const everything = place(topology, topology.tracks, topology.reads, 'measure')
  everything.layout.nodes.forEach((node, i) => {
    if (node.order >= 0) {
      topology.nodes[i]!.x = node.x
    }
  })
  measurements.set(topology, everything)
  return topology
}

// Lay out the haplotypes of `host.panel` and the reads it and `spec`'s
// `reads.filter` keep at the topology's x positions, stacking each read under
// the nodes it visits. When they keep everything, this returns the placement
// layoutTopology measured x from, the same object on every such call.
export function placeTubeMap(
  topology: TubeMapTopology,
  spec: Pick<TubeMapSpec, 'reads'> = {},
  host: PlacementHost = {},
): TubeMapLayout {
  tubeMapSpecOf(spec)
  tubeMapHostOf(host)
  return placeSubset(
    topology,
    selectTracks(topology, host.panel),
    selectReads(topology, readFilter(spec, host), host.panel),
  )
}

function placeSubset(
  topology: TubeMapTopology,
  tracks: readonly TopologyTrack[],
  reads: readonly TopologyTrack[],
  bandIdBase?: BandIdBase,
): TubeMapLayout {
  const measured = measurements.get(topology)
  return measured !== undefined &&
    tracks.length === topology.tracks.length &&
    reads.length === topology.reads.length
    ? measured.layout
    : place(topology, tracks, reads, 'topology', bandIdBase, measured?.busiest)
        .layout
}

function arrangeTopology(
  inputNodes: readonly InputNode[],
  inputTracks: readonly InputTrack[],
  inputReads: readonly InputTrack[],
  spec: TopologySpec,
  host: TopologyHost,
): TubeMapTopology | undefined {
  const unread = unreadInput(inputNodes, [...inputTracks, ...inputReads])
  if (unread !== undefined) {
    throw new Error(unread)
  }
  const state = emptyState(configFrom(spec, host))

  if (inputNodes.length === 0 || inputTracks.length === 0) {
    return undefined
  }

  // Boundary promotion: layout passes below populate the Node/Track fields
  // (width, order, x/y, path, indexSequence, etc.) before any reader runs.
  //
  // Nodes are referenced in inputs by internal `name` attribute and not by
  // index. Internally in e.g. a path's indexSequence we need to reference
  // nodes by *signed* index, so index 0 can never be used: budge everything
  // down and leave a hole (rather than an `undefined` entry) at 0, which we
  // won't iterate over. Made after the copy, because not every structuredClone
  // keeps a hole.
  structuredClone(inputNodes).forEach((node, i) => {
    node.seq ??= ''
    node.sequenceLength ??= node.seq.length
    state.nodes[i + 1] = node as LayoutNode
  })
  state.tracks = structuredClone(
    inputTracks.filter(
      track => track.hidden !== true && track.sequence.length > 0,
    ),
  ) as Track[]
  // Secondary alignments never draw, so drop them before the deep copy, the
  // most expensive step in a redraw.
  state.reads = state.config.showReads
    ? (structuredClone(
        inputReads.filter(read => read.is_secondary !== true),
      ) as Track[])
    : []

  if (state.tracks.length === 0) {
    return undefined
  }
  for (const track of state.tracks) {
    track.type ??= 'haplotype'
  }
  for (const read of state.reads) {
    read.type = 'read'
  }
  state.trackForRuler = state.tracks.find(
    track => track.indexOfFirstBase !== undefined,
  )?.name

  // Run against the visible tracks only, so hiding the reference doesn't leave
  // the layout straightened around a track that is no longer drawn.
  straightenTrack(state, 0)

  state.nodeMap = generateNodeMap(state)
  generateTrackIndexSequences(state, state.tracks)
  generateTrackIndexSequences(state, state.reads)
  state.tracks = orientedHaplotypes(state, state.tracks, state.tracks[0]!)
  generateNodeWidth(state)

  if (state.config.merge) {
    generateNodeSuccessors(state)
    generateNodeOrder(state)
    reverseReversedReads(state)
    mergeNodes(state)
    state.nodeMap = generateNodeMap(state)
    generateNodeWidth(state)
    generateTrackIndexSequences(state, state.tracks)
    generateTrackIndexSequences(state, state.reads)
  }

  generateNodeSuccessors(state)
  generateNodeDegree(state)
  generateNodeOrder(state)

  // can cause problems when there is a reversed single track node
  // OTOH, can solve problems with complex inversion patterns
  switchNodeOrientation(state)
  generateNodeOrder(state)
  reverseReversedReads(state)
  generateTrackIndexSequences(state, state.reads)

  return {
    spec,
    host,
    nodes: state.nodes,
    tracks: state.tracks,
    reads: state.reads,
    nodeMap: state.nodeMap,
    maxOrder: getMaxOrder(state),
    trackForRuler: state.trackForRuler,
  }
}

// The spec's read predicates and the host's focus, which every panel applies
interface ReadFilter {
  predicates: readonly ReadPredicate[]
  focus: ReadonlySet<string> | null
}

function readFilter(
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

function meets(read: TopologyTrack, predicate: ReadPredicate) {
  return 'equal' in predicate
    ? stated(read, predicate.field) === predicate.equal
    : 'oneOf' in predicate
      ? holds(predicate.oneOf, stated(read, predicate.field))
      : BOUNDS.every(bound => {
          const limit = predicate[bound]
          return (
            limit === undefined ||
            WITHIN[bound](read[predicate.field] ?? 0, limit)
          )
        })
}

function selectReads(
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

function selectTracks(
  topology: TubeMapTopology,
  facet: Facet | undefined,
): readonly TopologyTrack[] {
  if (
    facet === undefined ||
    (facet.field !== 'sample' && !(facet.field === 'walk' && 'reads' in facet))
  ) {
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

// The haplotypes among `tracks` beside the reference, a PanSN haplotype
// counted once however many walks it makes through the window
function haplotypeCount(
  topology: TubeMapTopology,
  tracks: readonly TopologyTrack[],
): number {
  const skip = references(topology)
  return new Set(
    tracks.flatMap(track => {
      if (skip.has(track)) {
        return []
      }
      const name = parsePanSN(track.name)
      return [name ? `${name.sample}#${name.haplotype}` : track]
    }),
  ).size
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

// One placement in a stack of them. Its layout keeps its own coordinates;
// `offsetY` moves it into the stack.
export interface FacetPanel {
  // undefined for the one panel of an unfaceted view
  facet?: Facet
  readCount: number
  // beside the reference, a PanSN haplotype counted once
  haplotypeCount: number
  layout: TubeMapLayout
  offsetY: number
}

export interface FacetedLayout {
  panels: FacetPanel[]
  // every panel and its label, in stack coordinates
  bounds: ImageBounds
}

// Room above each faceted panel for its label, and between one panel and the
// next label
export const FACET_LABEL_HEIGHT = 30
export const FACET_GAP = 40

// Place the topology once per facet and stack the placements top to bottom,
// the first where an unfaceted placement would draw. Every panel takes the
// topology's x, so the panels line up in x. Band ids run on from one panel to
// the next, so one id names one band, but panels that hold every haplotype
// share their haplotype bands' ids. A sample panel's bands take their share of
// the panel's haplotypes. Without `facet`, or with nothing to split, this is
// one panel of placeTubeMap's layout.
export function placeFacets(
  topology: TubeMapTopology,
  spec: Pick<TubeMapSpec, 'reads' | 'facet' | 'walks'> = {},
  host: Pick<PlacementHost, 'focusReadNames'> = {},
): FacetedLayout {
  tubeMapSpecOf(spec)
  tubeMapHostOf(host)
  const field = spec.facet?.field
  const subsets: FacetSubset[] =
    field === undefined
      ? []
      : field === 'sample'
        ? facetSamples(topology, spec, host)
        : field === 'walk'
          ? facetWalks(topology, spec, host)
          : facetReads(topology, field, spec, host)
  if (subsets.length === 0) {
    const reads = selectReads(topology, readFilter(spec, host), undefined)
    const layout = placeSubset(topology, topology.tracks, reads)
    return {
      panels: [
        {
          layout,
          readCount: reads.length,
          haplotypeCount: haplotypeCount(topology, topology.tracks),
          offsetY: 0,
        },
      ],
      bounds: layout.bounds,
    }
  }
  let nextBandId = BAND_ID_BASE
  let everyHaplotypeBandId: number | undefined
  let bottom = 0
  const panels = subsets.map(({ facet, tracks, reads }, i) => {
    const tubes =
      tracks.length === topology.tracks.length
        ? (everyHaplotypeBandId ??= nextBandId)
        : nextBandId
    const layout = placeSubset(topology, tracks, reads, {
      tubes,
      ...(tubes < nextBandId && { reads: nextBandId }),
    })
    for (const id of layout.bandMeta.keys()) {
      nextBandId = Math.max(nextBandId, id + 1)
    }
    const offsetY =
      i === 0 ? 0 : bottom + FACET_GAP + FACET_LABEL_HEIGHT - layout.bounds.minY
    bottom = offsetY + layout.bounds.maxY
    return {
      facet,
      readCount: reads.length,
      haplotypeCount: haplotypeCount(topology, tracks),
      layout,
      offsetY,
    }
  })
  return {
    panels,
    bounds: {
      minX: Math.min(...panels.map(p => p.layout.bounds.minX)),
      maxX: Math.max(...panels.map(p => p.layout.bounds.maxX)),
      minY: panels[0]!.layout.bounds.minY - FACET_LABEL_HEIGHT,
      maxY: bottom,
    },
  }
}

// The first id each part's bands take
type BandIdBase = Partial<Record<Part, number>>

// Place copies of the topology's nodes and the given tracks and reads,
// measuring x from them or taking the topology's. Haplotype bands take ids
// from BAND_ID_BASE and read bands straight after, unless `bandIdBase`
// says otherwise. Bands scale to the busier of `busiest` and the edges placed.
function place(
  topology: TubeMapTopology,
  tracks: readonly TopologyTrack[],
  reads: readonly TopologyTrack[],
  x: 'measure' | 'topology',
  bandIdBase: BandIdBase = {},
  busiest: BusiestEdges = {},
): Placement {
  const state = emptyState(configFrom(topology.spec, topology.host))
  topology.nodes.forEach((node, i) => {
    state.nodes[i] = { ...node } as LayoutNode
  })
  state.tracks = tracks.map(track => ({ ...track }) as Track)
  state.reads = reads.map(read => ({ ...read }) as Track)
  state.nodeMap = topology.nodeMap
  state.maxOrder = topology.maxOrder
  state.trackForRuler = topology.trackForRuler

  // Banded haplotypes leave the reference its lane and join the reads'
  // overlay, above the reads, before calculateTrackWidth and
  // generateLaneAssignment see the tracks.
  const { stats, unstrand } = state.config
  const haplotypeBandIdBase = bandIdBase.tubes ?? BAND_ID_BASE
  const reference = stats.tubes === 'band' ? laneReference(state) : undefined
  const haplotypeBands =
    reference === undefined
      ? undefined
      : bandHaplotypes(state, reference, {
          firstId: haplotypeBandIdBase,
          busiestElsewhere: busiest.tubes,
          duplicates: tracks.length === topology.tracks.length,
        })
  if (reference !== undefined && haplotypeBands !== undefined) {
    state.tracks = [reference]
  }

  calculateTrackWidth(state, topology.tracks, reference)
  generateLaneAssignment(state)
  // also places the nodes that only filtered-out reads visit
  generateReadOnlyNodeAttributes(state)

  // A band crosses exactly two nodes, so placeReads and the shapes handle it
  // like any read, and node heights grow with the edge count rather than the
  // read or haplotype count.
  const readBands =
    stats.reads === 'band' && state.reads.length > 0
      ? buildBands(
          state,
          state.reads,
          'read',
          bandIdBase.reads ??
            haplotypeBandIdBase + (haplotypeBands?.bands.length ?? 0),
          busiest.reads,
        )
      : undefined
  if (readBands !== undefined) {
    state.reads = readBands.bands
  }
  const banded: Bandings = {}
  for (const [part, unit, banding] of [
    ['tubes', 'haplotype', haplotypeBands],
    ['reads', 'read', readBands],
  ] as const) {
    if (banding !== undefined) {
      reverseReversedReads(state, banding.bands)
      generateTrackIndexSequences(state, banding.bands)
      banded[part] = {
        unit,
        total: banding.total,
        reverse: !unstrand && banding.bands.some(b => b.is_reverse),
      }
    }
  }
  if (haplotypeBands !== undefined) {
    state.reads = haplotypeBands.bands.concat(state.reads)
  }

  placeReads(state)
  state.tracks = state.tracks.concat(state.reads)

  if (x === 'measure') {
    generateNodeXCoords(state)
  }

  generateSVGShapesFromPath(state)
  return {
    layout: {
      nodes: state.nodes,
      tracks: state.tracks,
      reads: state.reads,
      nodeMap: state.nodeMap,
      shapes: state.shapes,
      bounds: getImageDimensions(state),
      maxOrder: state.maxOrder,
      trackForRuler: state.trackForRuler,
      bandMeta: state.bandMeta,
      banded,
    },
    busiest: { tubes: haplotypeBands?.busiest, reads: readBands?.busiest },
  }
}

// Return true if the given name names a reverse strand node, and false otherwise.
export function isReverse(nodeName: string): boolean {
  return nodeName.startsWith('-')
}

// Get the forward version of a node name, which may be either forward or backward (negative)
export function forward(nodeName: string): string {
  return isReverse(nodeName) ? nodeName.substring(1) : nodeName
}

// Get the reverse version of a node name, which may be either forward or backward (negative)
export function reverse(nodeName: string): string {
  return isReverse(nodeName) ? nodeName : `-${nodeName}`
}

// Get the opposite orientation node name for the given node.
export function flip(nodeName: string): string {
  return isReverse(nodeName) ? forward(nodeName) : reverse(nodeName)
}

// Whether a signed node index visits its node forward. Index 0 is never a
// node, so no visit is -0.
export function isForwardIndex(n: number): boolean {
  return n > 0
}

// Turn around every node the given track visits in reverse before it visits
// it forward, so that track reads left to right, and flip every track's and
// read's visits to those nodes to match, as switchNodeOrientationForPaths
// does for the nodes it switches.
function straightenTrack(state: LayoutState, index: number): void {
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

function turnNode(node: Node): void {
  node.seq = getReverseComplement(node.seq)
  node.switched = node.switched !== true
}

// generates attributes (node.y, node.contentHeight) for nodes without tracks, only reads
function generateReadOnlyNodeAttributes(state: LayoutState): void {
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
function placeReads(state: LayoutState): void {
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

  // place read segments which are without node
  const bottomY = calculateBottomY(state)
  const elementsWithoutNode: ElementWithoutNode[] = []
  state.reads.forEach((read, idx) => {
    // The nearest node visit before and after each segment. A read starts and
    // ends on a node, so only its first and last segments lack one.
    const prevSegment: (Segment | undefined)[] = []
    const nextSegment: (Segment | undefined)[] = []
    let visit: Segment | undefined
    read.path.forEach((seg, i) => {
      prevSegment[i] = visit
      if (seg.node !== null) {
        visit = seg
      }
    })
    visit = undefined
    for (let i = read.path.length - 1; i >= 0; i -= 1) {
      nextSegment[i] = visit
      if (read.path[i]!.node !== null) {
        visit = read.path[i]
      }
    }

    read.path.forEach((element, pathIdx) => {
      if (element.y === undefined) {
        const previousVisitToNode = prevSegment[pathIdx]
        const nextVisitToNode = nextSegment[pathIdx]

        // Specifically referring to segments between a cycle that's traversing from right to left
        const betweenCycleReverseTraversal = Boolean(
          // A segment can be between a cycle if it there are nodes on both sides
          nextVisitToNode &&
          previousVisitToNode &&
          // A segment is between a cycle if the next node it visits is behind the previous node it visited
          (previousVisitToNode.order > nextVisitToNode.order ||
            // A segment can also be between a cycle if it's visiting the same node it just visited in the same direction
            (nextVisitToNode.order === previousVisitToNode.order &&
              nextVisitToNode.isForward === previousVisitToNode.isForward)),
        )

        element.betweenCycleReverseTraversal = betweenCycleReverseTraversal

        elementsWithoutNode.push({
          readIndex: idx,
          pathIndex: pathIdx,
          previousY: previousVisitToNode?.y,
          previousNode: previousVisitToNode?.node,
        })
      }
    })
  })

  elementsWithoutNode.sort((a, b) => compareNoNodeReads(state, a, b))
  elementsWithoutNode.forEach(element => {
    const read = state.reads[element.readIndex]!
    const segment = read.path[element.pathIndex]!
    segment.y = bottomY[segment.order]!
    bottomY[segment.order]! += read.width
  })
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
  // Get arrays of the read entry/exit/internal-ness records we want to work on
  let incomingReads = node.incomingReads.filter(([readID]) =>
    toPlace.has(readID),
  )
  const outgoingReads = node.outgoingReads.filter(([readID]) =>
    toPlace.has(readID),
  )
  const internalReads = node.internalReads.filter(readID => toPlace.has(readID))

  // Only actually use the top margin if we have any reads on the node.
  if (
    incomingReads.length === 0 &&
    outgoingReads.length === 0 &&
    internalReads.length === 0
  ) {
    topMargin = 0
  }

  // twice the margin, as sequenceTubeMap spaces them, keeps reads out of the
  // lanes beside them
  const startY = node.y + node.contentHeight + topMargin * 2

  // Sort incoming reads by how far back along each path its last placed
  // segment is (decisionStep: the smallest k >= 1 where path[pathIdx - k].y
  // is set, or pathIdx + 1 when none is) and then by that segment's y
  const incomingKeys = incomingReads.map(entry => {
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
    return { entry, decisionStep, y: foundY }
  })
  incomingKeys.sort(compareIncomingReadKeys)
  incomingReads = incomingKeys.map(k => k.entry)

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

interface ElementWithoutNode {
  readIndex: number
  pathIndex: number
  previousY: number | undefined
  previousNode: number | null | undefined
}

// compare read segments which are outside of nodes to sort them in a good horizontal
// and then vertical display order.
function compareNoNodeReads(
  state: LayoutState,
  a: ElementWithoutNode,
  b: ElementWithoutNode,
): number {
  const readA = state.reads[a.readIndex]!
  const readB = state.reads[b.readIndex]!
  const segmentA = readA.path[a.pathIndex]!
  const segmentB = readB.path[b.pathIndex]!
  // Sort by order by segments
  if (segmentA.order !== segmentB.order) {
    return segmentA.order - segmentB.order
  }
  // Sort by reads' source track
  if (readA.sourceTrackID !== readB.sourceTrackID) {
    return readA.sourceTrackID - readB.sourceTrackID
  }
  // Sort by order of previous node
  if (a.previousNode && b.previousNode) {
    const prevNodeA = state.nodes[a.previousNode]
    const prevNodeB = state.nodes[b.previousNode]
    if (prevNodeA && prevNodeB && prevNodeA.order !== prevNodeB.order) {
      return prevNodeA.order - prevNodeB.order
    }
  }
  // Segments on the reverse-going part of a cycle go below the rest, in
  // reverse order, so a loop that starts on the outside stays there and rolls
  // up in order with the other loops.
  const aPrev = a.previousY ?? 0
  const bPrev = b.previousY ?? 0
  const aReverse = segmentA.betweenCycleReverseTraversal === true
  const bReverse = segmentB.betweenCycleReverseTraversal === true
  if (aReverse !== bReverse) {
    return aReverse ? 1 : -1
  }
  return aReverse ? bPrev - aPrev : aPrev - bPrev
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

// Compare tracks based on ordering at their first convergence
function compareTrackByInitialOrdering(trackA: Track, trackB: Track): number {
  // Find the first node where the two tracks converge, sort by layer.
  const pathA = trackA.path
  const pathB = trackB.path

  let AIndex = 0
  let BIndex = 0
  while (AIndex < pathA.length && BIndex < pathB.length) {
    const a = pathA[AIndex]!
    const b = pathB[BIndex]!
    const trackAOrder = a.order
    const trackBOrder = b.order
    if (trackAOrder === trackBOrder && a.node && b.node) {
      return (b.y ?? 0) - (a.y ?? 0)
    } else if (trackAOrder < trackBOrder) {
      AIndex += 1
    } else if (trackAOrder > trackBOrder) {
      BIndex += 1
    } else {
      // Orders are equal but are traversing out of nodes
      AIndex += 1
      BIndex += 1
    }
  }

  // Tracks do not converge, keep the same ordering
  return 0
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

// The segments a track draws, in order: one per node visit, plus one per
// order slot it passes or turns around in without visiting a node. They carry
// no lanes or coordinates yet.
function basicPath(state: LayoutState, track: Track): Segment[] {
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

// Turn each read that visits only reverse nodes around to visit them forward
function reverseReversedReads(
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
      const { sequenceLength } = nodeByName(state, entry.nodeName)
      entry.mismatches = entry.mismatches.map(mm =>
        mirroredMismatch(mm, sequenceLength),
      )
    }

    const firstOffset = read.firstNodeOffset ?? 0
    const firstLen = nodeByName(state, read.sequence[0]!).sequenceLength
    const lastLen = nodeByName(state, read.sequence.at(-1)!).sequenceLength
    read.firstNodeOffset = firstLen - (read.finalNodeCoverLength ?? 0)
    read.finalNodeCoverLength = lastLen - firstOffset
  })
}

// A mismatch on the opposite strand: its position counted from the node's
// other end and its bases reverse-complemented. The pivot is sequenceLength,
// not node.width, because positions count bases.
export function mirroredMismatch(
  mm: Mismatch,
  sequenceLength: number,
): Mismatch {
  const span =
    mm.type === 'insertion'
      ? 0
      : mm.type === 'deletion'
        ? (mm.length ?? 0)
        : (mm.seq?.length ?? 0)
  return {
    ...mm,
    pos: sequenceLength - mm.pos - span,
    ...(mm.seq !== undefined && { seq: getReverseComplement(mm.seq) }),
  }
}

const IUPAC_BASES = 'ACGTRYSWKMBDHVNacgtryswkmbdhvn'
const IUPAC_COMPLEMENTS = 'TGCAYRSWMKVHDBNtgcayrswmkvhdbn'

function getReverseComplement(s: string): string {
  let result = ''
  for (let i = s.length - 1; i >= 0; i -= 1) {
    const at = IUPAC_BASES.indexOf(s.charAt(i))
    result += at === -1 ? 'N' : IUPAC_COMPLEMENTS.charAt(at)
  }
  return result
}

// for each track: generate sequence of node indices from seq. of node names.
// Tracks revisit the same names, so each name resolves once per call.
function generateTrackIndexSequences(
  state: LayoutState,
  tracksOrReads: Track[],
): void {
  const signedIndexOf = new Map<string, number>()
  tracksOrReads.forEach(track => {
    track.indexSequence = track.sequence.map(nodeName => {
      let signed = signedIndexOf.get(nodeName)
      if (signed === undefined) {
        const index = state.nodeMap.get(forward(nodeName))
        if (index === undefined) {
          throw new Error(
            `Track ${track.name ?? track.id} visits unknown node ${nodeName}`,
          )
        }
        signed = isReverse(nodeName) ? -index : index
        signedIndexOf.set(nodeName, signed)
      }
      return signed
    })
  })
}

// Tracks enter and leave a node this far outside it horizontally
const NODE_HORIZONTAL_SLACK = 20

// The box around every node outline and track shape. A turnaround's corners
// reach as far out as its vertical rectangles draw, a px past their xEnd, so
// the rectangles and curves stand in for them.
function getImageDimensions(state: LayoutState): ImageBounds {
  const bounds: ImageBounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  }

  const { rectangles, verticalRectangles, curves } = state.shapes
  for (const shapes of [rectangles, verticalRectangles, curves]) {
    for (const { xStart, xEnd } of shapes) {
      bounds.minX = Math.min(bounds.minX, xStart, xEnd)
      bounds.maxX = Math.max(bounds.maxX, xStart, xEnd)
    }
  }

  for (const { xEnd } of verticalRectangles) {
    bounds.maxX = Math.max(bounds.maxX, xEnd + 1)
  }

  state.nodes.forEach((node: MaybeUnplacedNode) => {
    if (node.x !== undefined) {
      bounds.minX = Math.min(bounds.minX, node.x - 9)
      bounds.maxX = Math.max(
        bounds.maxX,
        node.x + NODE_HORIZONTAL_SLACK + node.pixelWidth,
      )
    }
    if (node.y !== undefined) {
      bounds.minY = Math.min(bounds.minY, node.y - 10)
      bounds.maxY = Math.max(bounds.maxY, node.y + node.contentHeight + 10)
    }
  })

  state.tracks.forEach(track => {
    track.path.forEach(segment => {
      const y = segment.y ?? 0
      bounds.maxY = Math.max(bounds.maxY, y + track.width)
      bounds.minY = Math.min(bounds.minY, y)
    })
  })

  return bounds
}

// Resolve a (possibly reverse-oriented) node name to its layout node. Every
// caller runs after generateNodeMap, so a miss is a programming error.
function nodeByName(state: LayoutState, nodeName: string): LayoutNode {
  const index = state.nodeMap.get(forward(nodeName))
  const node = index === undefined ? undefined : state.nodes[index]
  if (node === undefined) {
    throw new Error(`Unknown node ${nodeName}`)
  }
  return node
}

// map node names to node indices
function generateNodeMap(state: LayoutState): Map<string, number> {
  const nodeMap = new Map<string, number>()
  state.nodes.forEach((node, index) => {
    nodeMap.set(node.name, index)
  })
  return nodeMap
}

// adds a successor-array to each node containing the indices of the nodes coming directly after the current node
function generateNodeSuccessors(state: LayoutState): void {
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
function compactOrders(orders: readonly number[]): number[] {
  const used = [...new Set(orders.filter(order => order >= 0))].sort(
    (a, b) => a - b,
  )
  const rank = new Map(used.map((order, i) => [order, i]))
  return orders.map(order => rank.get(order) ?? order)
}

// generate global sequence of nodes from left to right, starting with first track and adding other tracks sequentially
function generateNodeOrder(state: LayoutState): void {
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
function getMaxOrder(state: LayoutState): number {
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
function generateNodeDegree(state: LayoutState): void {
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

// Orient the nodes to suit the tracks and reads
function switchNodeOrientation(state: LayoutState): void {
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

// calculates the concrete values for the nodes' x-coordinates
function generateNodeXCoords(state: LayoutState): void {
  let currentX = 0
  let nextX = 20
  let currentOrder = -1
  const sortedNodes = state.nodes.slice()
  sortedNodes.sort(compareNodesByOrder)
  const extra = calculateExtraSpace(state)

  sortedNodes.forEach(node => {
    if (node.order >= 0) {
      if (node.order > currentOrder) {
        currentOrder = node.order
        currentX = nextX + 10 * extra[node.order]!
      }
      node.x = currentX
      nextX = Math.max(nextX, currentX + 40 + node.pixelWidth)
    }
  })
}

// A lane change rising or falling this many px or less keeps sequenceTubeMap's
// slope; one rising further turns steeper
const RISE_KNEE = 35

// The extra space, in units of 10 px, that a gap takes for a track rising or
// falling `rise` px across it. Past RISE_KNEE it grows with the square root of
// the rise, so a long jump steepens its curve more than it widens the column.
function riseExtra(rise: number): number {
  return rise <= RISE_KNEE
    ? rise / 17.5
    : (RISE_KNEE / 17.5) * Math.sqrt(rise / RISE_KNEE)
}

// calculates additional horizontal space needed between two nodes
// two neighboring nodes have to be moved further apart if there is a lot going on in between them
// -> edges turning to vertical orientation should not overlap
function calculateExtraSpace(state: LayoutState): number[] {
  const slots = state.maxOrder + 1
  const leftSideEdges = new Array<number>(slots).fill(0)
  const rightSideEdges = new Array<number>(slots).fill(0)
  const fallAngleAdjustment = new Array<number>(slots).fill(0)
  const extra: number[] = []

  state.tracks.forEach(track => {
    for (let i = 1; i < track.path.length; i += 1) {
      const seg = track.path[i]!
      const prevSeg = track.path[i - 1]!
      // Track is going to the same node, account for space taken up by edges looping around
      if (seg.order === prevSeg.order) {
        // repeat or translocation
        if (seg.isForward) {
          leftSideEdges[seg.order]! += 1
        } else {
          rightSideEdges[seg.order]! += 1
        }
      } else {
        // TODO: Extra space should also be accounted when there are too many tracks curving at the nodes
        const gap = Math.max(seg.order, prevSeg.order)
        fallAngleAdjustment[gap] = Math.max(
          riseExtra(Math.abs((seg.y ?? 0) - (prevSeg.y ?? 0))),
          fallAngleAdjustment[gap]!,
        )
      }
    }
  })

  extra.push(Math.max(0, leftSideEdges[0]! - 1))
  for (let i = 1; i <= state.maxOrder; i += 1) {
    // Extra space uses space needed for edges(tracks looping), or space needed to limit rise/fall angle, whichever is larger
    extra.push(
      Math.max(
        Math.max(0, leftSideEdges[i]! - 1) +
          Math.max(0, rightSideEdges[i - 1]! - 1),
        fallAngleAdjustment[i]!,
      ),
    )
  }
  return extra
}

// Gather each order slot's segments, those visiting one node together, then
// sweep left to right giving every segment a lane
function generateLaneAssignment(state: LayoutState): void {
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
  const potentialAdjustmentValues = new Set<number>()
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
        potentialAdjustmentValues.add(track.idealY - currentY)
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

  adjustVertically(state, assignment, potentialAdjustmentValues)
}

// moves all tracks at a single horizontal location (=order) up/down to minimize lane changes
function adjustVertically(
  state: LayoutState,
  assignment: NodeAssignment[],
  potentialAdjustmentValues: Set<number>,
): void {
  let verticalAdjustment = 0
  let minAdjustmentCost = Number.MAX_SAFE_INTEGER

  potentialAdjustmentValues.forEach(moveBy => {
    const cost = getVerticalAdjustmentCost(state, assignment, moveBy)
    if (cost < minAdjustmentCost) {
      minAdjustmentCost = cost
      verticalAdjustment = moveBy
    }
  })

  assignment.forEach(node => {
    if (node.node !== null) {
      state.nodes[node.node]!.y += verticalAdjustment
    }
    node.tracks.forEach(track => {
      const seg = state.tracks[track.trackID]!.path[track.segmentID]!
      seg.y = seg.y! + verticalAdjustment
    })
  })
}

// Budge down all nodes and out-of-node tracks below this node by this amount
function adjustVertically3(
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

// calculates cost of vertical adjustment as vertical distance * width of track
function getVerticalAdjustmentCost(
  state: LayoutState,
  assignment: NodeAssignment[],
  moveBy: number,
): number {
  let result = 0
  assignment.forEach(node => {
    node.tracks.forEach(track => {
      const { type, path, width } = state.tracks[track.trackID]!
      if (typeof track.idealY === 'number' && type !== 'read') {
        result +=
          Math.abs(track.idealY - moveBy - path[track.segmentID]!.y!) * width
      }
    })
  })
  return result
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

function compareNodesByOrder(
  a: MaybeUnplacedNode,
  b: MaybeUnplacedNode,
): number {
  if (a.order !== b.order) {
    return a.order - b.order
  }
  if (a.y !== undefined && b.y !== undefined) {
    return a.y - b.y
  }
  return 0
}

const NARROW_WIDTH = 4

function logTubeWidth(track: TopologyTrack, invalid: number) {
  return track.count !== undefined
    ? Math.round((Math.log(Math.max(track.count, 1)) + 1) * NARROW_WIDTH)
    : track.type === 'read'
      ? NARROW_WIDTH
      : invalid
}

function calculateTrackWidth(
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

// The x of base `base` of a read's visit, counted from the node's left end
// on a forward visit and from its right end on a reverse one
function readBaseX(state: LayoutState, seg: Segment, base: number): number {
  const node = state.nodes[seg.node!]!
  return clampedXCoordinateOfBaseWithinNode(
    node,
    seg.isForward ? base : node.sequenceLength - base,
  )
}

// returns the x coordinate (in pixels) of (the left side) of the given base
// position within the given node, or null if the position is past its end
export function getXCoordinateOfBaseWithinNode(
  node: Node,
  base: number,
): number | null {
  if (base > node.sequenceLength) {
    return null
  } // equality is allowed
  return clampedXCoordinateOfBaseWithinNode(node, base)
}

// Same, but a base outside the node maps to the nearest node edge. Callers that
// have to produce a coordinate no matter what use this: falling back to 0 would
// put the shape at the far left of the whole image instead.
export function clampedXCoordinateOfBaseWithinNode(
  node: Node,
  base: number,
): number {
  const [nodeLeftX, nodeRightX] = nodePixelCoordinatesInX(node)
  if (node.sequenceLength === 0) {
    return nodeLeftX
  }
  const clamped = Math.min(Math.max(base, 0), node.sequenceLength)
  return nodeLeftX + (clamped / node.sequenceLength) * (nodeRightX - nodeLeftX)
}

// transforms the info in the tracks' path attribute into actual coordinates
// and saves them in shapes.rectangles and shapes.curves
function generateSVGShapesFromPath(state: LayoutState): void {
  state.extraLeft = new Array<number>(state.maxOrder + 1).fill(0)
  state.extraRight = new Array<number>(state.maxOrder + 1).fill(0)

  // generate x coords where each order starts and ends
  const orderStartX: number[] = []
  const orderEndX: number[] = []
  state.nodes.forEach((node: MaybeUnplacedNode) => {
    if (node.x !== undefined) {
      orderStartX[node.order] = node.x
      orderEndX[node.order] = Math.max(
        orderEndX[node.order] ?? -Infinity,
        node.x + node.pixelWidth,
      )
    }
  })

  const reference = state.tracks[0]

  // Helps generation of verticalRectangles, correct increments of extraRight and extraLeft
  state.tracks.sort(compareTrackByInitialOrdering)

  state.tracks.forEach(track => {
    const { id, name, type, width, path } = track
    const rectangle = (
      xStart: number,
      xEnd: number,
      yStart: number,
      isForward: boolean,
    ): void => {
      state.shapes.rectangles.push({
        xStart: Math.min(xStart, xEnd),
        yStart,
        xEnd: Math.max(xStart, xEnd),
        yEnd: yStart + width - 1,
        id,
        name,
        type,
        ...(isForward ? {} : { reverse: true }),
      })
    }
    const exitX = (seg: Segment) =>
      seg.isForward ? orderEndX[seg.order]! : orderStartX[seg.order]!
    const beyond = (isForward: boolean, ...xs: number[]) =>
      isForward ? Math.max(...xs) : Math.min(...xs)
    const band = state.bandMeta.has(id)
    const last = path[path.length - 1]!
    const endX = band
      ? exitX({ ...last, isForward: !last.isForward })
      : type === 'read'
        ? readBaseX(state, last, track.finalNodeCoverLength ?? 0)
        : exitX(last) + (last.isForward ? 20 : -20)

    const first = path[0]!
    let yStart = first.y!
    let xStart = band
      ? exitX(first)
      : type === 'read'
        ? readBaseX(state, first, track.firstNodeOffset ?? 0)
        : first.isForward
          ? orderStartX[first.order]! - 20
          : orderEndX[first.order]! + 20

    for (let i = 1; i < path.length; i += 1) {
      const prev = path[i - 1]!
      const seg = path[i]!
      if (seg.y === yStart) {
        continue
      }
      const step = seg.order - prev.order
      const crosses = step === 1 || step === -1
      const readEnds = type === 'read' && seg === last
      const xEnd = beyond(
        prev.isForward,
        exitX(prev),
        xStart,
        ...(readEnds && !crosses ? [endX] : []),
      )
      if (xEnd !== xStart) {
        rectangle(xStart, xEnd, yStart, prev.isForward)
      }
      const yEnd = seg.y!
      if (crosses) {
        const entryX =
          step === 1 ? orderStartX[seg.order]! : orderEndX[seg.order]!
        const xNext = readEnds ? beyond(step === -1, entryX, endX) : entryX
        state.shapes.curves.push({
          xStart: step === 1 ? xEnd : xEnd + 1,
          yStart,
          xEnd: step === 1 ? xNext + 1 : xNext,
          yEnd,
          width,
          id,
          name,
          type,
          nodeStart: prev.node,
          nodeEnd: seg.node,
          orderStart: prev.order,
          orderEnd: seg.order,
          ...(track === reference ? { reference: true } : {}),
        })
        xStart = xNext
      } else {
        generateTurnaround(
          state,
          track,
          prev.isForward ? 1 : -1,
          { x: xEnd, edge: exitX(prev) },
          yStart,
          yEnd,
          seg.order,
        )
        xStart = xEnd
      }
      yStart = yEnd
    }

    if (!band || endX !== xStart) {
      rectangle(xStart, endX, yStart, last.isForward)
    }
  })
}

// Sankey-mode synthesis: one synthetic "read" per (srcSigned → dstSigned) edge,
// fed through the normal placeReads/generateSVGShapesFromPath pipeline so the
// band gets the same lane assignment, loop topology and bezier shape as a real
// read. A read band takes its source's palette; a haplotype band carries its
// share of the haplotypes for the colorer to shade by.
//
// Synthetic-track ids live above this base so they don't collide with real
// track ids and so click/hover handlers can show count info instead of the
// per-read info dialog.
const BAND_ID_BASE = 1_000_000_000
export const isBandId = (id: number) => id >= BAND_ID_BASE

// Build one synthetic read per (srcSigned → dstSigned) edge in `source`
// (real reads, or the alt haplotype tracks). The synthetic reads replace the
// real ones BEFORE placeReads runs, so:
//   • placeReads sees N_edges reads instead of N_reads (huge node-height win),
//   • each band gets a lane and an "right-down-left-up-right" loop topology
//     for free (placeReads handles reversals and out-of-order jumps),
//   • generateSVGShapesFromPath emits exactly one TrackCurve per band using
//     the same bezier as a real read — no special draw path needed.
//
// The synthetic track's `sequence` is just the two signed node names. After
// generateTrackIndexSequences runs, indexSequence is set and the rest of the
// layout follows.
function buildBands(
  state: LayoutState,
  source: Track[],
  unit: BandUnit,
  firstId: number,
  busiestElsewhere = 0,
): { bands: Track[]; total: number; busiest: number } {
  // Aggregate by signed-edge key. Preserve orientation so e.g. (+A→+B) and
  // (-B→-A) stack as separate bands — they're different visual flows.
  interface EdgeAgg {
    sSigned: number
    dSigned: number
    sName: string
    dName: string
    // distinct walks, so a walk that loops back over an edge, or crosses it
    // both ways unstranded, counts once
    count: number
    // every crossing, loops included, which is what sizes the band
    crossings: number
    sourceTrackID: number
    lastSource: number
  }
  const edges = new Map<number, EdgeAgg>()
  let total = 0
  // One number per signed edge: signed indices run from -span to span.
  const span = state.nodes.length
  const edgeKey = (s: number, d: number): number =>
    (s + span) * (2 * span + 1) + d + span
  // Unstranded, (+A→+B) and (-B→-A) refer to the same underlying
  // graph connection, so both collapse into the smaller of their two keys;
  // whichever orientation is seen first determines the visual band direction.
  const unstrand = state.config.unstrand
  for (const [sourceIndex, item] of source.entries()) {
    // a deduplicated walk stands for `count` identical haplotypes
    const weight = Math.max(item.count ?? 1, 1)
    total += weight
    const seq = item.indexSequence
    if (seq.length < 2) {
      continue
    }
    for (let i = 0; i < seq.length - 1; i += 1) {
      const sSigned = seq[i]!
      const dSigned = seq[i + 1]!
      const srcNode = state.nodes[Math.abs(sSigned)]!
      const dstNode = state.nodes[Math.abs(dSigned)]!
      const key = unstrand
        ? Math.min(edgeKey(sSigned, dSigned), edgeKey(-dSigned, -sSigned))
        : edgeKey(sSigned, dSigned)
      const existing = edges.get(key)
      if (existing === undefined) {
        edges.set(key, {
          sSigned,
          dSigned,
          sName: sSigned < 0 ? `-${srcNode.name}` : srcNode.name,
          dName: dSigned < 0 ? `-${dstNode.name}` : dstNode.name,
          count: weight,
          crossings: weight,
          sourceTrackID: item.sourceTrackID,
          lastSource: sourceIndex,
        })
      } else {
        existing.crossings += weight
        if (existing.lastSource !== sourceIndex) {
          existing.count += weight
          existing.lastSource = sourceIndex
        }
      }
    }
  }

  // A band's width grows from BAND_MIN_WIDTH to BAND_MAX_WIDTH with the square
  // root of its crossings over the busiest edge's, so one heavy edge does not
  // thin the rest to nothing. The busiest edge is the topology's, so a band is
  // as wide in a panel or under a read filter as in the whole view.
  let maxEdgeCount = busiestElsewhere
  for (const edge of edges.values()) {
    maxEdgeCount = Math.max(maxEdgeCount, edge.crossings)
  }
  const BAND_MIN_WIDTH = READ_WIDTH
  const BAND_MAX_WIDTH = 60
  const widthForCount = (c: number): number => {
    if (maxEdgeCount <= 1) {
      return BAND_MIN_WIDTH
    }
    return (
      BAND_MIN_WIDTH +
      (BAND_MAX_WIDTH - BAND_MIN_WIDTH) * Math.sqrt(c / maxEdgeCount)
    )
  }

  const synthetic: Track[] = []
  let i = 0
  for (const edge of edges.values()) {
    const id = firstId + i
    const share =
      unit === 'haplotype' ? { count: edge.count, total } : undefined
    const shareText = share === undefined ? '' : ` (${formatShare(share)})`
    const crossingsText =
      edge.crossings === edge.count
        ? ''
        : `, ${edge.crossings.toLocaleString('en-US')} crossings`
    const label = `${edge.count.toLocaleString('en-US')} ${unit}${edge.count === 1 ? '' : 's'}${shareText}${crossingsText}: Node ${edge.sName} → Node ${edge.dName}`
    state.bandMeta.set(id, { count: edge.count, label })
    // A band draws from its source node's edge to its target's, whatever its
    // offsets. They place it, as covering no base of either node:
    //   • firstNodeOffset = src.sequenceLength, past src's last base
    //   • finalNodeCoverLength = 0, before dst's first base
    // The crucial side effect is in placeReadSet's conflict check: at any
    // node B with an incoming edge (A→B) and an outgoing edge (B→C), the
    // incoming's finalNodeCoverLength=0 and the outgoing's firstNodeOffset=
    // B.length leave them with no horizontal overlap, so they share a single
    // lane. Node heights collapse from ~(N_in + N_out) lanes down to
    // ~max(N_in, N_out) lanes.
    //
    // Note: reverseReversedReads will swap firstNodeOffset/finalNodeCoverLength
    // for fully-reverse synthetics. The math works out: pre-flip values of
    // (srcLen, 0) become post-flip (newSrcLen, 0), which is the same pattern
    // — bands stay edge-only regardless of orientation.
    const srcLen = state.nodes[Math.abs(edge.sSigned)]!.sequenceLength
    synthetic.push({
      id,
      sourceTrackID: edge.sourceTrackID,
      type: 'read',
      // Human-readable so the name surfaces sensibly in any UI that uses it
      // (right-click → add to group, etc.) — and so trackTooltipText fallback
      // shows something meaningful.
      name: label,
      sequence: [edge.sName, edge.dName],
      indexSequence: [],
      path: [],
      // assignReadsToNodes keeps a width already set
      width: widthForCount(edge.crossings),
      firstNodeOffset: srcLen,
      finalNodeCoverLength: 0,
      sequenceNew: [
        { nodeName: edge.sName, mismatches: [] },
        { nodeName: edge.dName, mismatches: [] },
      ],
      mapping_quality: 0,
      is_secondary: false,
      sample_name: null,
      read_group: null,
      score: edge.count,
      haplotypeShare: share,
    })
    i += 1
  }

  return { bands: synthetic, total, busiest: maxEdgeCount }
}

function laneReference(state: LayoutState): Track {
  const ruler =
    state.trackForRuler === undefined
      ? undefined
      : state.tracks.find(track => track.name === state.trackForRuler)
  return ruler ?? state.tracks[0]!
}

// Band every haplotype but the reference, which keeps its lane and the ruler.
// Undefined when no alternate crosses an edge: a haplotype that stays on one
// node makes no band, and its node would get no y from the read overlay.
function bandHaplotypes(
  state: LayoutState,
  ref: Track,
  {
    firstId,
    busiestElsewhere,
    duplicates,
  }: {
    firstId: number
    busiestElsewhere: number | undefined
    duplicates: boolean
  },
) {
  // A deduplicated reference walk also stands for the haplotypes identical to
  // it through the window; where every haplotype is placed, those belong in
  // the bands, not the reference lane.
  const refDuplicates = duplicates ? (ref.count ?? 1) - 1 : 0
  const altHaplotypes = state.tracks.filter(track => track !== ref)
  if (refDuplicates > 0) {
    altHaplotypes.push({ ...ref, count: refDuplicates })
  }
  if (altHaplotypes.length === 0) {
    return undefined
  }
  const banding = buildBands(
    state,
    altHaplotypes,
    'haplotype',
    firstId,
    busiestElsewhere,
  )
  return banding.bands.length > 0 ? banding : undefined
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
function orientedHaplotypes(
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

function formatShare({ count, total }: HaplotypeShare): string {
  const share = count / total
  if (share < 0.01) {
    return '<1%'
  }
  if (share > 0.99 && count < total) {
    return '>99%'
  }
  return `${Math.round(share * 100)}%`
}

const MIN_BEND_WIDTH = 7

// Emit the vertical rectangles + rounded corners for a track turning around at
// one end of an order slot. The two directions are mirror images of each other:
// a forward-to-reverse turn bulges out to the right of the node and consumes an
// `extraRight` slot, a reverse-to-forward turn bulges out to the left and
// consumes an `extraLeft` slot. `dir` is +1 for right, -1 for left.
function generateTurnaround(
  state: LayoutState,
  { width: trackWidth, id: trackID, name: trackName, type }: Track,
  dir: 1 | -1,
  // where the track turns, at most 4 px past the node's edge, which spaces
  // the turns there
  { x, edge }: { x: number; edge: number },
  yStart: number,
  yEnd: number,
  order: number,
): void {
  const extra = dir === 1 ? state.extraRight : state.extraLeft
  const offset = 10 * extra[order]!
  // The turn's apex, and the outward direction from it.
  const apex = edge + dir * (offset + 5)
  const radius = MIN_BEND_WIDTH
  const stem = Math.min(MIN_BEND_WIDTH, trackWidth)
  const yTop = Math.min(yStart, yEnd)
  const yBottom = Math.max(yStart, yEnd)
  // The incoming/outgoing stubs run from the node's edge out to the apex. The
  // one-pixel asymmetry between the two directions is carried over verbatim
  // from the original pair of functions.
  const stubNear = dir === 1 ? x : apex - 1
  const stubFar = dir === 1 ? apex : x

  const horizontal = (segTop: number): void => {
    state.shapes.verticalRectangles.push({
      xStart: stubNear,
      yStart: segTop,
      xEnd: stubFar,
      yEnd: segTop + trackWidth - 1,
      id: trackID,
      name: trackName,
      type,
    })
  }
  // elongate the incoming and outgoing rectangles a bit past the node
  horizontal(yStart)
  state.shapes.verticalRectangles.push({
    xStart: dir === 1 ? apex + radius : apex - radius - stem,
    yStart: yTop + trackWidth + radius - 1,
    xEnd: dir === 1 ? apex + radius + stem - 1 : apex - radius - 1,
    yEnd: yBottom - radius + 1,
    id: trackID,
    name: trackName,
    type,
  })
  horizontal(yEnd)

  const inner = apex + dir * radius
  const outer = apex + dir * (radius + stem)

  // bottom 90 degree bend
  let d = `M ${apex} ${yBottom}`
  d += ` Q ${inner} ${yBottom} ${inner} ${yBottom - radius}`
  d += ` H ${outer}`
  d += ` Q ${outer} ${yBottom + trackWidth} ${apex} ${yBottom + trackWidth}`
  d += ' Z '
  state.shapes.corners.push({ path: d, id: trackID, name: trackName, type })

  // top 90 degree bend
  d = `M ${apex} ${yTop}`
  d += ` Q ${outer} ${yTop} ${outer} ${yTop + trackWidth + radius}`
  d += ` H ${inner}`
  d += ` Q ${inner} ${yTop + trackWidth} ${apex} ${yTop + trackWidth}`
  d += ' Z '
  state.shapes.corners.push({ path: d, id: trackID, name: trackName, type })
  extra[order]! += 1
}

// The x extent of a node's bases: pixelWidth, plus about half a character
// each side when nodes are a base per character
export function nodePixelCoordinatesInX(node: Node): [number, number] {
  const nodeLeftX = node.x - 4
  const nodeRightX = node.x + node.pixelWidth + 4
  return [nodeLeftX, nodeRightX]
}

// calculate node widths depending on sequence lengths and chosen calculation method
function generateNodeWidth(state: LayoutState): void {
  const sizing = state.config.nodeWidth
  switch (sizing.by) {
    case 'log':
      state.nodes.forEach(node => {
        node.width = 1 + Math.log2(Math.max(node.sequenceLength, 1))
        node.pixelWidth = Math.round((node.width - 1) * DEFAULT_CHAR_WIDTH)
      })
      break
    case 'linear': {
      const basesPerCharacter = sizing.basesPerPixel * DEFAULT_CHAR_WIDTH
      state.nodes.forEach(node => {
        node.width = node.sequenceLength / basesPerCharacter
        node.pixelWidth = Math.max(
          Math.round((node.width - 1) * DEFAULT_CHAR_WIDTH),
          0,
        )
      })
      break
    }
    case 'value':
      state.nodes.forEach(node => {
        node.width = sizing.px / DEFAULT_CHAR_WIDTH
        node.pixelWidth = Math.round(sizing.px)
      })
      break
    case 'character': {
      // The label draws a base per character from x - 4, in a monospace font
      // whose character width the caller measures. pixelWidth runs from the
      // first character to the last, so the outline, 9 px wider each side,
      // holds the whole label, and nodePixelCoordinatesInX's half character
      // each side puts base i under letter i.
      const charWidth = sizing.charWidth
      state.nodes.forEach(node => {
        node.width = node.sequenceLength
        node.pixelWidth = Math.round(
          charWidth * Math.max(node.sequenceLength - 1, 0),
        )
      })
      break
    }
  }
}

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

// The index of a node's one neighbor on this side, or 0 when it has none,
// several, or a track end.
function soleNeighbor(neighbors: Neighbors, index: number): number {
  return neighbors.count[index] === 1 ? Math.abs(neighbors.first[index]!) : 0
}

// remove redundant nodes
// two nodes A and B can be merged if all tracks leaving A go directly into B
// and all tracks entering B come directly from A
// (plus no inversions involved)
function mergeNodes(state: LayoutState): void {
  const pred = noNeighbors(state.nodes.length)
  const succ = noNeighbors(state.nodes.length)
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
        mergedEntries.at(-1)!.mismatches.push(...mismatches)
      } else if (absorbed[index] === 1 && isReverse(nodeName) && i < last) {
        carried.push(...mismatches)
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
      byVisit[at]!.push(...mismatches)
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
