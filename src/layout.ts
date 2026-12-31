// The tube map layout, from input nodes and tracks to drawable shapes. Ported
// from the original sequenceTubeMap JS, where it shared one module with the d3
// drawing. It runs in two phases, each on a fresh LayoutState: layoutTopology
// merges, orders, orients and sizes the nodes and fixes their x, and
// placeTubeMap stacks a chosen set of tracks and reads on that topology.
import { bandHaplotypes, buildBands } from './bands.ts'
import { configFrom } from './config.ts'
import {
  facetReads,
  facetSamples,
  facetWalks,
  haplotypeCount,
  holdsEveryHaplotype,
  readFilter,
  selectReads,
  selectTracks,
} from './facets.ts'
import { stepForward, turnsDrawn } from './forwardSteps.ts'
import { laneReference } from './haplotypes.ts'
import { calculateTrackWidth, generateLaneAssignment } from './lanes.ts'
import { mergeNodes } from './merge.ts'
import { maxOf, minOf } from './minMax.ts'
import {
  generateNodeDegree,
  generateNodeOrder,
  generateNodeSuccessors,
  getMaxOrder,
} from './nodeOrder.ts'
import { generateNodeWidth, generateNodeXCoords } from './nodeX.ts'
import {
  faceOneWay,
  orientedHaplotypes,
  reverseReversedReads,
  straightenTrack,
  switchNodeOrientation,
  turnNodes,
} from './orientation.ts'
import { BAND_ID_BASE, unreadInput } from './readInputs.ts'
import { generateReadOnlyNodeAttributes, placeReads } from './readLanes.ts'
import { tubeMapHostOf, tubeMapSpecOf } from './readSpec.ts'
import { generateSVGShapesFromPath, getImageDimensions } from './shapes.ts'
import { topologySpec } from './spec.ts'
import {
  emptyState,
  generateNodeMap,
  generateTrackIndexSequences,
} from './state.ts'
import { placeTurns } from './turns.ts'

import type { FacetSubset } from './facets.ts'
import type {
  Facet,
  LayoutHost,
  Part,
  PlacementHost,
  PlacementSpec,
  TopologyHost,
  TopologySpec,
  TubeMapSpec,
} from './spec.ts'
import type {
  LayoutState,
  BandMeta,
  Bandings,
  MaybeUnset,
  TubeMapTopology,
} from './state.ts'
import type { Turns } from './turns.ts'
import type {
  HaplotypeShare,
  ImageBounds,
  InputNode,
  InputTrack,
  LayoutNode,
  Track,
  TrackShapes,
  TrackType,
} from './types.ts'

export { topologySpec } from './spec.ts'
export type {
  TubeMapStep,
  Part,
  ZeroAnchored,
  LinearScale,
  LinearEnds,
  NodeWidth,
  TubeWidth,
  ReadPredicate,
  LiftedWalk,
  TubeMapSpec,
  TopologyHost,
  ReadFacet,
  SampleFacet,
  WalkFacet,
  Facet,
  PlacementHost,
  PlacementSpec,
  LayoutHost,
  TopologySpec,
} from './spec.ts'
export {
  DEFAULT_CHAR_WIDTH,
  TUBE_WIDTH,
  LINEAR_BASES_PER_CHARACTER,
} from './config.ts'
export type {
  BandUnit,
  BandMeta,
  Banding,
  Bandings,
  TopologyNode,
  TopologyTrack,
  TubeMapTopology,
} from './state.ts'
export {
  isReverse,
  forward,
  reverse,
  flip,
  isForwardIndex,
  mirroredMismatch,
} from './strand.ts'
export { UNREACHABLE_ORDER } from './nodeOrder.ts'
export {
  getXCoordinateOfBaseWithinNode,
  clampedXCoordinateOfBaseWithinNode,
  nodePixelCoordinatesInX,
} from './nodeX.ts'
export { READ_WIDTH } from './readLanes.ts'
export { isBandId } from './bands.ts'
export { haplotypesIn } from './haplotypes.ts'
export {
  facetHoldsRead,
  facetReads,
  facetSamples,
  liftedWalkNames,
  facetWalks,
} from './facets.ts'
export type { FacetSubset } from './facets.ts'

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

export interface TubeMapLayout {
  /**
   * What to draw: `rectangles` (straight tube segments), `curves` (tubes
   * changing lane between nodes) and `turns` (tubes turning around beside a
   * node, as an inversion does). Each shape has coordinates and its track's
   * `id`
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
  /** The order of the rightmost column, one less than the count of columns */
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
  turns: Turns
}

// Each topology's placement of every track and read, which fixed its x and
// its band widths' scale
const measurements = new WeakMap<TubeMapTopology, Placement>()

// Merge, order and orient the nodes under the visible haplotypes of
// `inputTracks` and, unless `reads.show` is false, every primary alignment in
// `inputReads` or typed `read` in `inputTracks`, then size them and fix their x
// positions. Undefined when no visible haplotype is left. No input is modified.
// Track 0, the first haplotype, is the reference the layout straightens.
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
  const everything = place(topology, wholeView(topology), 'measure')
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
// the nodes it visits. When the panel holds every haplotype and they keep every
// read, this returns the placement layoutTopology measured x from, the same
// object on every such call.
export function placeTubeMap(
  topology: TubeMapTopology,
  spec: PlacementSpec = {},
  host: PlacementHost = {},
): TubeMapLayout {
  tubeMapSpecOf(spec)
  tubeMapHostOf(host)
  return placeSubset(topology, {
    facet: host.panel,
    tracks: selectTracks(topology, host.panel),
    reads: selectReads(topology, readFilter(spec, host), host.panel),
  })
}

// The haplotypes and reads of one placement, and the panel they are for,
// undefined where nothing is faceted
type Subset = Omit<FacetSubset, 'facet'> & { facet: Facet | undefined }

const wholeView = ({ tracks, reads }: TubeMapTopology): Subset => ({
  facet: undefined,
  tracks,
  reads,
})

function placeSubset(
  topology: TubeMapTopology,
  subset: Subset,
  bandIdBase?: BandIdBase,
): TubeMapLayout {
  const measured = measurements.get(topology)
  return measured !== undefined &&
    holdsEveryHaplotype(subset.facet) &&
    subset.reads.length === topology.reads.length
    ? measured.layout
    : place(topology, subset, 'topology', bandIdBase, measured).layout
}

// Merges and indexes what is left again, returning how many nodes that is
function mergeChains(state: LayoutState): number {
  mergeNodes(state)
  state.nodeMap = generateNodeMap(state)
  generateNodeWidth(state)
  generateTrackIndexSequences(state, state.tracks)
  generateTrackIndexSequences(state, state.reads)
  return state.nodes.length
}

// Copies of the tracks, each with arrays and edits of its own: a clone keeps
// what two tracks share as one, and the passes that turn and merge nodes would
// edit it twice. Cloned as one list, so whatever else they share is copied once.
// A track of an earlier layout loses the width and share it was given there,
// which would size and stack a read as the band it is not
const ownTracks = (tracks: readonly InputTrack[]) =>
  (structuredClone(tracks) as Track[]).map(track => {
    const own: MaybeUnset<Track, 'width'> = {
      ...track,
      sequence: [...track.sequence],
      ...(track.sequenceNew && {
        sequenceNew: track.sequenceNew.map(entry => ({
          ...entry,
          mismatches: entry.mismatches.map(mismatch => ({ ...mismatch })),
        })),
      }),
    }
    delete own.width
    delete own.haplotypeShare
    return own as Track
  })

// Copies of the nodes with the fields an input states and no others: the passes
// take a node with an x or a y for one they have placed
const ownNode = ({
  name,
  seq,
  sequenceLength,
  boxWidth,
  merge,
}: InputNode): LayoutNode => {
  const bases = seq ?? ''
  const own: InputNode & Pick<LayoutNode, 'members'> = {
    name,
    seq: bases,
    sequenceLength: sequenceLength ?? bases.length,
    ...(boxWidth !== undefined && { boxWidth }),
    ...(merge !== undefined && { merge }),
    members: [name],
  }
  return own as LayoutNode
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
  // won't iterate over. A hole in the input, as an earlier layout's nodes have,
  // is closed up: merging nodes reads every index past 0.
  let index = 0
  inputNodes.forEach(node => {
    index += 1
    state.nodes[index] = ownNode(node)
  })
  const shown = inputTracks.filter(track => track.hidden !== true)
  const steps = (track: InputTrack) => track.sequence.length > 0
  state.tracks = ownTracks(
    shown.filter(track => track.type !== 'read' && steps(track)),
  )
  // A read passed among the haplotypes is laid out with the reads. Secondary
  // alignments never draw, so drop them before the deep copy, the most
  // expensive step in a redraw.
  state.reads = state.config.showReads
    ? ownTracks(
        shown
          .filter(track => track.type === 'read')
          .concat(inputReads)
          .filter(read => read.is_secondary !== true && steps(read)),
      )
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
  // before any node has an order, so that a read orders the nodes it visits
  // the same way whichever strand it is stored on
  reverseReversedReads(state)
  generateTrackIndexSequences(state, state.reads)
  generateNodeWidth(state)

  if (state.config.merge) {
    generateNodeSuccessors(state)
    generateNodeOrder(state)
    mergeChains(state)
  }

  generateNodeSuccessors(state)
  generateNodeDegree(state)
  generateNodeOrder(state)

  // can cause problems when there is a reversed single track node
  // OTOH, can solve problems with complex inversion patterns
  switchNodeOrientation(state)
  generateNodeOrder(state)
  stepForward(state)
  // a node that faces another way can close a cycle, which draws more turns than
  // it saved
  const turns = turnsDrawn(state)
  const turned = faceOneWay(state)
  if (turned !== undefined) {
    generateNodeOrder(state)
    stepForward(state)
    if (turnsDrawn(state) >= turns) {
      turnNodes(state, turned)
      generateNodeOrder(state)
      stepForward(state)
    }
  }
  reverseReversedReads(state)
  generateTrackIndexSequences(state, state.reads)

  // a chain read on both strands is one once its nodes all face one way
  const before = state.nodes.length
  if (state.config.merge && mergeChains(state) < before) {
    generateNodeSuccessors(state)
    generateNodeDegree(state)
    generateNodeOrder(state)
  }
  // once strands are settled: before, a run stored on both strands reads as turns
  stepForward(state)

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

// One placement in a stack of them. Its layout keeps its own coordinates;
// `offsetY` moves it into the stack.
export interface FacetPanel {
  // undefined for the one panel of an unfaceted view
  facet?: Facet
  readCount: number
  // beside the reference, a PanSN haplotype counted once and a deduplicated walk
  // `count` times but in its own sample's panel, where it is one. The total of
  // `layout.banded.tubes` where the tubes band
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
  spec: PlacementSpec & Pick<TubeMapSpec, 'facet' | 'walks'> = {},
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
    const layout = placeSubset(topology, { ...wholeView(topology), reads })
    return {
      panels: [
        {
          layout,
          readCount: reads.length,
          haplotypeCount: haplotypeCount(topology, undefined),
          offsetY: 0,
        },
      ],
      bounds: layout.bounds,
    }
  }
  let nextBandId = BAND_ID_BASE
  let everyHaplotypeBandId: number | undefined
  let bottom = 0
  const panels = subsets.map((subset, i) => {
    const { facet, reads } = subset
    const tubes = holdsEveryHaplotype(facet)
      ? (everyHaplotypeBandId ??= nextBandId)
      : nextBandId
    const layout = placeSubset(topology, subset, {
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
      haplotypeCount: haplotypeCount(topology, facet),
      layout,
      offsetY,
    }
  })
  return {
    panels,
    bounds: {
      minX: minOf(panels.map(p => p.layout.bounds.minX)),
      maxX: maxOf(panels.map(p => p.layout.bounds.maxX)),
      minY: panels[0]!.layout.bounds.minY - FACET_LABEL_HEIGHT,
      maxY: bottom,
    },
  }
}

// The first id each part's bands take
type BandIdBase = Partial<Record<Part, number>>

// Place copies of the topology's nodes and the tracks and reads of a subset,
// measuring x from them or taking the topology's. Haplotype bands take ids
// from BAND_ID_BASE and read bands straight after, unless `bandIdBase`
// says otherwise. Bands scale to the busier of the edges placed and those of the
// placement x was `measured` from.
function place(
  topology: TubeMapTopology,
  { facet, tracks, reads }: Subset,
  x: 'measure' | 'topology',
  bandIdBase: BandIdBase = {},
  measured?: Placement,
): Placement {
  const busiest = measured?.busiest ?? {}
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
          everyHaplotype: holdsEveryHaplotype(facet),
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
      ? buildBands(state, state.reads, 'read', {
          firstId:
            bandIdBase.reads ??
            haplotypeBandIdBase + (haplotypeBands?.bands.length ?? 0),
          busiestElsewhere: busiest.reads,
        })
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
  state.turns = placeTurns(state)
  if (measured !== undefined) {
    // the lane changes have the room the gaps were measured with
    const { left, right } = measured.turns
    state.turns.left = state.turns.left.map((n, i) => Math.min(n, left[i]!))
    state.turns.right = state.turns.right.map((n, i) => Math.min(n, right[i]!))
  }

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
    turns: state.turns,
  }
}
