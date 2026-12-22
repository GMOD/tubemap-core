// Each node's width, its x, and the x of a base within it
import { DEFAULT_CHAR_WIDTH } from './config.ts'
import { compareNodesByOrder } from './state.ts'

import type { LayoutState } from './state.ts'
import type { Node } from './types.ts'

// calculates the concrete values for the nodes' x-coordinates
export function generateNodeXCoords(state: LayoutState): void {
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

// The x extent of a node's bases: pixelWidth, plus about half a character
// each side when nodes are a base per character
export function nodePixelCoordinatesInX(node: Node): [number, number] {
  const nodeLeftX = node.x - 4
  const nodeRightX = node.x + node.pixelWidth + 4
  return [nodeLeftX, nodeRightX]
}

// calculate node widths depending on sequence lengths and chosen calculation method
export function generateNodeWidth(state: LayoutState): void {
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
