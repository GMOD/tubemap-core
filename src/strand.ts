// Signed node names and indices, and what a turn does to a node's bases

import type { Mismatch, Node } from './types.ts'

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

export function turnNode(node: Node): void {
  node.seq = getReverseComplement(node.seq)
  node.members = node.members.toReversed().map(flip)
  node.switched = node.switched !== true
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
