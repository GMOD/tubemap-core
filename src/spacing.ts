// The px a layout leaves between what it draws

// How far nodeOutlinePath draws a node's box outside its x extent and its tubes,
// past the 4 px that its first and last base run out by
export const NODE_PAD = 5

// Down a column: from the tubes of one node to those of the next, whose boxes
// are then 4 px apart, and between a node's tubes and a tube passing it
export const NODE_GAP = 2 * NODE_PAD + 4
export const TUBE_GAP = NODE_PAD + 4

// From a node to the reads and bands that pass it, over or under
export const PASSING_GAP = 2 * NODE_PAD

// The least between two columns, and what a gap takes over that: half the width of
// the widest tube that changes lanes in it, up to WIDE_ROOM, and TURN_ROOM where
// a tube turns around in it
export const COLUMN_GAP = 28
export const WIDE_ROOM = 12
export const TURN_ROOM = 12

// How far a haplotype runs on past the node it ends in, short of one that ends
// across the least gap
export const END_STUB = COLUMN_GAP / 2 - 2
