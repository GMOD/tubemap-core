// The px a layout leaves between what it draws

// How far nodeOutlinePath draws a node's box outside its x extent and its tubes,
// past the 4 px that its first and last base run out by. A host reads a node's
// own from its `pad`
export const NODE_PAD = 5

// The same where nodes are a base per character: hosts write the bases across
// the top of the box, 14 px high on a baseline 4 px down, which reach 6 px over
// the tubes
export const LETTERED_NODE_PAD = 9

// The least between two columns
export const COLUMN_GAP = 28

// What a gap takes over the least: half the width of the widest tube that changes
// lanes in it, until the two come to WIDE_COLUMN_GAP, and TURN_ROOM where a tube
// turns around in it
const WIDE_COLUMN_GAP = 40
export const TURN_ROOM = 12

export interface Spacing {
  nodePad: number
  // Down a column: from the tubes of one node to those of the next, whose boxes
  // are then 4 px apart, and between a node's tubes and a tube passing it
  nodeGap: number
  tubeGap: number
  // From a node to the reads and bands that pass it, over or under
  passingGap: number
  columnGap: number
  // The most a gap takes for the widest tube that changes lanes in it
  wideRoom: number
  // How far a haplotype runs on past the node it ends in, short of one that ends
  // across the least gap
  endStub: number
}

// Boxes lie as far apart whatever their padding
export function spacingAround(nodePad: number): Spacing {
  const columnGap = COLUMN_GAP + 2 * (nodePad - NODE_PAD)
  return {
    nodePad,
    nodeGap: 2 * nodePad + 4,
    tubeGap: nodePad + 4,
    passingGap: 2 * nodePad,
    columnGap,
    wideRoom: WIDE_COLUMN_GAP - columnGap,
    endStub: columnGap / 2 - 2,
  }
}
