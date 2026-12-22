// The working state the layout's passes share, and the lookups over it
import { forward, isReverse } from './strand.ts'

import type { LayoutConfig } from './config.ts'
import type { Part, TopologyHost, TopologySpec } from './spec.ts'
import type { LayoutNode, Segment, Track, TrackShapes } from './types.ts'

// Node and Track declare some fields that not every entry gets: layout places
// only the nodes a track or read reaches, and a normal read has no width until
// assignReadsToNodes.
export type MaybeUnset<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>

export type MaybeUnplacedNode = MaybeUnset<LayoutNode, 'x' | 'y'>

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

// A node before placement gives it a y and the reads through it
export type TopologyNode = Omit<
  LayoutNode,
  'y' | 'contentHeight' | 'incomingReads' | 'outgoingReads' | 'internalReads'
>

// A haplotype or read before placement gives it a width and lanes
export type TopologyTrack = Omit<Track, 'path' | 'width'>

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

// One haplotype's segment in a column, with the segments beside it on its path in
// the columns to its left and right, or its nearest visits there. `joined` is the
// left one where a step of the path, which is drawn, runs between the two, and
// `turned` the segment before it on the path where the tube turns around between
// them, both being in this column.
export interface TubeSegment {
  track: Track
  segment: Segment
  left: Segment | undefined
  right: Segment | undefined
  joined: Segment | undefined
  turned: Segment | undefined
}

// The segments of one column that visit one node, or a single segment passing
// or turning in a gap when `node` is null
export interface LaneBlock {
  node: number | null
  tubes: TubeSegment[]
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
export interface LayoutState {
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
  // The haplotypes' lanes (not the reads'), top to bottom in each order slot.
  columns: LaneBlock[][]
  extraLeft: number[]
  extraRight: number[]
  // horizontal order of the rightmost node
  maxOrder: number
  shapes: TrackShapes
  trackForRuler: string | undefined
  bandMeta: Map<number, BandMeta>
}

export function emptyState(config: LayoutConfig): LayoutState {
  return {
    config,
    nodes: [],
    tracks: [],
    reads: [],
    nodeMap: new Map(),
    nodesPerOrder: [],
    nodeOrders: [],
    columns: [],
    extraLeft: [],
    extraRight: [],
    maxOrder: -1,
    shapes: emptyTrackShapes(),
    trackForRuler: undefined,
    bandMeta: new Map(),
  }
}

// for each track: generate sequence of node indices from seq. of node names.
// Tracks revisit the same names, so each name resolves once per call.
export function generateTrackIndexSequences(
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

// Resolve a (possibly reverse-oriented) node name to its layout node. Every
// caller runs after generateNodeMap, so a miss is a programming error.
export function nodeByName(state: LayoutState, nodeName: string): LayoutNode {
  const index = state.nodeMap.get(forward(nodeName))
  const node = index === undefined ? undefined : state.nodes[index]
  if (node === undefined) {
    throw new Error(`Unknown node ${nodeName}`)
  }
  return node
}

// map node names to node indices
export function generateNodeMap(state: LayoutState): Map<string, number> {
  const nodeMap = new Map<string, number>()
  state.nodes.forEach((node, index) => {
    nodeMap.set(node.name, index)
  })
  return nodeMap
}

export function compareNodesByOrder(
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
