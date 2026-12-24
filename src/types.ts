export type MismatchType = 'insertion' | 'deletion' | 'substitution'

export interface Mismatch {
  type: MismatchType
  pos: number
  seq?: string
  length?: number
}

export interface ReadSequenceEntry {
  nodeName: string
  mismatches: Mismatch[]
}

export type TrackType = 'haplotype' | 'read'

export interface TrackRectangle {
  xStart: number
  yStart: number
  xEnd: number
  yEnd: number
  id: number
  name?: string | undefined
  type?: TrackType | undefined
  // set on a horizontal run its track travels right to left
  reverse?: boolean
}

export interface TrackCurve {
  xStart: number
  yStart: number
  xEnd: number
  yEnd: number
  width: number
  id: number
  name?: string | undefined
  type?: TrackType | undefined
  // the nodes the curve leaves and enters, null at a gap in a track's path
  nodeStart: number | null
  nodeEnd: number | null
  // the order slots it leaves and enters
  orderStart: number
  orderEnd: number
  // a curve of track 0, the reference, which a steep gap gives its width first
  reference?: boolean
  path?: string
}

// A tube turning around beside a node, all of it. xStart is where it leaves the
// node's column, xEnd how far it reaches from there, to the left or right.
export interface TrackTurn {
  path: string
  xStart: number
  yStart: number
  xEnd: number
  yEnd: number
  id: number
  name?: string | undefined
  type?: TrackType | undefined
}

export interface Segment {
  order: number
  lane?: number
  isForward: boolean
  node: number | null
  y?: number
}

// Loose input shape: just the basics produced by vgExtractTracks /
// vgExtractReads. Layout passes accrete indexSequence / path / width.
export interface InputTrack {
  id: number
  name?: string
  sequence: string[]
  type?: TrackType
  count?: number
  hidden?: boolean
  sourceTrackID: number
  indexOfFirstBase?: number
  isCompletelyReverse?: boolean
  // Read-specific fields populated by vgExtractReads.
  sequenceNew?: ReadSequenceEntry[]
  firstNodeOffset?: number
  finalNodeCoverLength?: number
  mapping_quality?: number
  is_secondary?: boolean
  is_reverse?: boolean
  sample_name?: string | null
  read_group?: string | null
  cigar_string?: string
  score?: number
}

// How many of the banded haplotypes take a band
export interface HaplotypeShare {
  count: number
  total: number
}

// Layout-complete track shape, as layoutTubeMap returns it.
export interface Track extends InputTrack {
  indexSequence: number[]
  path: Segment[]
  width: number
  haplotypeShare?: HaplotypeShare | undefined
}

// Loose input shape passed to layoutTubeMap. Its passes (generateNodeWidth →
// generateNodeOrder → generateLaneAssignment → generateNodeXCoords) accrete
// more fields, producing the full `Node` below. A graph fetched with
// removeSequences has no seq, and sequenceLength defaults to seq's length.
export interface InputNode {
  name: string
  seq?: string
  sequenceLength?: number
  // Its pixelWidth, rounded, whatever the width scale, for a node drawn out of
  // scale, such as a stretch known by its length alone. `merge` joins it to none
  boxWidth?: number
  // false keeps `merge` from joining it to its neighbors
  merge?: boolean
}

// Layout-complete node — fields used by drawing code after the pipeline.
// (Marked optional only for the genuinely conditional fields like switched/d.)
// layoutTubeMap fills in seq, as '' when the input had none, and
// sequenceLength.
export interface Node extends InputNode {
  seq: string
  sequenceLength: number
  width: number
  pixelWidth: number
  order?: number | undefined
  y: number
  contentHeight: number
  // How far outside its x extent and its tubes nodeOutlinePath draws its box
  pad: number
  x: number
  successors: number[]
  predecessors: number[]
  tracks: number[]
  degree: number
  // The input nodes this one draws, left to right, as a walk over it reads them:
  // `-` before one drawn against its own strand. More than one where `merge`
  // joined a chain.
  members: string[]
  // seq is the input's reverse complement; a merged node carries its first's
  switched?: boolean
  incomingReads: [number, number][]
  outgoingReads: [number, number][]
  internalReads: number[]
  d?: string
}

// Node after generateNodeOrder() has run — order is guaranteed to be set.
export interface LayoutNode extends Node {
  order: number
}

// Drawing instructions from one layout, in layout coordinates.
export interface TrackShapes {
  rectangles: TrackRectangle[]
  curves: TrackCurve[]
  turns: TrackTurn[]
}

// The extent of the drawn content, in layout coordinates.
export interface ImageBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}
