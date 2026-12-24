// Each node's width, its x, and the x of a base within it
import { DEFAULT_CHAR_WIDTH } from './config.ts'
import { compareNodesByOrder } from './state.ts'
import { turnsRoom } from './turns.ts'

import type { LayoutState } from './state.ts'
import type { LayoutNode, Node } from './types.ts'

// calculates the concrete values for the nodes' x-coordinates
export function generateNodeXCoords(state: LayoutState): void {
  let currentX = 0
  let nextX = 20
  let currentOrder = -1
  const sortedNodes = state.nodes.slice()
  sortedNodes.sort(compareNodesByOrder)
  const extra = extraGaps(state)
  const { columnGap } = state.config.spacing

  sortedNodes.forEach(node => {
    if (node.order >= 0) {
      if (node.order > currentOrder) {
        currentOrder = node.order
        currentX = nextX + extra[node.order]!
      }
      node.x = currentX
      nextX = Math.max(nextX, currentX + columnGap + node.pixelWidth)
    }
  })
}

// A lane change rising or falling this many px or less keeps sequenceTubeMap's
// slope; one rising further turns steeper
const RISE_KNEE = 35

// The px a gap widens by for a track rising or falling `rise` px across it. Past
// RISE_KNEE it grows with the square root of the rise, so a long jump steepens
// its curve more than it widens the column.
function riseExtra(rise: number): number {
  return (
    (rise <= RISE_KNEE ? rise : RISE_KNEE * Math.sqrt(rise / RISE_KNEE)) / 1.75
  )
}

// The px each column's gap to the one before it takes over the least: room for
// the turns on both sides of it, and between them for its steepest lane change
// and for the widest tube that changes lanes, which a short gap would draw thin
function extraGaps({ tracks, turns, maxOrder, config }: LayoutState): number[] {
  const rises = new Array<number>(maxOrder + 1).fill(0)
  const widest = new Array<number>(maxOrder + 1).fill(0)
  for (const { path, width } of tracks) {
    path.forEach((segment, i) => {
      const before = path[i - 1]
      if (before !== undefined && before.order !== segment.order) {
        const gap = Math.max(segment.order, before.order)
        const rise = Math.abs((segment.y ?? 0) - (before.y ?? 0))
        rises[gap] = Math.max(rises[gap]!, rise)
        widest[gap] = Math.max(widest[gap]!, Math.min(rise, width))
      }
    })
  }
  const { wideRoom, columnGap } = config.spacing
  return rises.map(
    (rise, i) =>
      riseExtra(rise) +
      Math.min(widest[i]! / 2, wideRoom) +
      turnsRoom(turns.left[i]!, turns.right[i - 1] ?? 0, columnGap),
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
  state.nodes.forEach(node => {
    node.pad = state.config.spacing.nodePad
  })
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
      // first character to the last, so the outline, `pad` px wider each
      // side, holds the whole label of characters up to 13 px wide, and
      // nodePixelCoordinatesInX's half character each side puts base i under
      // letter i.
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
  for (const node of state.nodes.filter(isOutOfScale)) {
    node.width = node.boxWidth / DEFAULT_CHAR_WIDTH
    node.pixelWidth = Math.round(node.boxWidth)
  }
}

const isOutOfScale = (
  node: LayoutNode,
): node is LayoutNode & { boxWidth: number } => node.boxWidth !== undefined
