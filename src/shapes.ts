// What to draw: each track's path as rectangles, curves and turnarounds, and the
// box around them all
import { maxOf, minOf } from './minMax.ts'
import { clampedXCoordinateOfBaseWithinNode } from './nodeX.ts'
import { SLOT_PX, turnReach } from './turns.ts'

import type { LayoutState, MaybeUnplacedNode } from './state.ts'
import type { ImageBounds, Segment, Track } from './types.ts'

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

// The box around every node outline and track shape. A turnaround's corners
// reach as far out as its vertical rectangles draw, a px past their xEnd, so
// the rectangles and curves stand in for them.
export function getImageDimensions(state: LayoutState): ImageBounds {
  const bounds: ImageBounds = {
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity,
  }

  const { nodePad, endStub } = state.config.spacing
  // how far a node's outline and its stroke reach past the node
  const outline = nodePad + 1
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
      bounds.minX = Math.min(bounds.minX, node.x - outline)
      bounds.maxX = Math.max(bounds.maxX, node.x + endStub + node.pixelWidth)
    }
    if (node.y !== undefined) {
      bounds.minY = Math.min(bounds.minY, node.y - outline)
      bounds.maxY = Math.max(bounds.maxY, node.y + node.contentHeight + outline)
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

// The x of base `base` of a read's visit, counted from the node's left end
// on a forward visit and from its right end on a reverse one
function readBaseX(state: LayoutState, seg: Segment, base: number): number {
  const node = state.nodes[seg.node!]!
  return clampedXCoordinateOfBaseWithinNode(
    node,
    seg.isForward ? base : node.sequenceLength - base,
  )
}

// transforms the info in the tracks' path attribute into actual coordinates
// and saves them in shapes.rectangles and shapes.curves
export function generateSVGShapesFromPath(state: LayoutState): void {
  // generate x coords where each order starts and ends
  const orderStartX: number[] = []
  const orderEndX: number[] = []
  const { endStub } = state.config.spacing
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
    // px a lane change starts or ends past a column, clear of the turns there
    const clear = (order: number, right: boolean) =>
      right
        ? turnReach(state.turns.right[order]!)
        : -turnReach(state.turns.left[order]!)
    // a band's end on its node's own edge, which in a column of wider nodes lies
    // short of the column's
    const bandX = ({ node }: Segment, right: boolean) => {
      const { x, pixelWidth } = state.nodes[node!]!
      return right ? x + pixelWidth : x
    }
    const beyond = (isForward: boolean, xs: readonly number[]) =>
      isForward ? maxOf(xs) : minOf(xs)
    const band = state.bandMeta.has(id)
    const last = path[path.length - 1]!
    const endX = band
      ? bandX(last, !last.isForward)
      : type === 'read'
        ? readBaseX(state, last, track.finalNodeCoverLength ?? 0)
        : exitX(last) + (last.isForward ? endStub : -endStub)

    const first = path[0]!
    let yStart = first.y!
    let xStart = band
      ? bandX(first, first.isForward)
      : type === 'read'
        ? readBaseX(state, first, track.firstNodeOffset ?? 0)
        : first.isForward
          ? orderStartX[first.order]! - endStub
          : orderEndX[first.order]! + endStub

    for (let i = 1; i < path.length; i += 1) {
      const prev = path[i - 1]!
      const seg = path[i]!
      if (seg.y === yStart) {
        continue
      }
      const step = seg.order - prev.order
      const crosses = step === 1 || step === -1
      const readEnds = type === 'read' && seg === last
      const xEnd = beyond(prev.isForward, [
        exitX(prev) + (crosses ? clear(prev.order, prev.isForward) : 0),
        xStart,
        ...(readEnds && !crosses ? [endX] : []),
      ])
      if (xEnd !== xStart) {
        rectangle(xStart, xEnd, yStart, prev.isForward)
      }
      const yEnd = seg.y!
      if (crosses) {
        const entryX =
          clear(seg.order, step === -1) +
          (step === 1 ? orderStartX[seg.order]! : orderEndX[seg.order]!)
        const xNext = readEnds ? beyond(step === -1, [entryX, endX]) : entryX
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
          state.turns.slots.get(seg)!,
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

const MIN_BEND_WIDTH = 7

// Emit the vertical rectangles + rounded corners for a track turning around at
// one end of an order slot. The two directions are mirror images of each other:
// a forward-to-reverse turn bulges out to the right of the node and a
// reverse-to-forward turn to the left. `dir` is +1 for right, -1 for left.
function generateTurnaround(
  state: LayoutState,
  { width: trackWidth, id: trackID, name: trackName, type }: Track,
  dir: 1 | -1,
  // where the track turns, at most 4 px past the node's edge, which spaces
  // the turns there
  { x, edge }: { x: number; edge: number },
  yStart: number,
  yEnd: number,
  slot: number,
): void {
  // The turn's apex, and the outward direction from it.
  const apex = edge + dir * (SLOT_PX * slot + 5)
  const radius = MIN_BEND_WIDTH
  const stem = Math.min(MIN_BEND_WIDTH, trackWidth)
  const yTop = Math.min(yStart, yEnd)
  const yBottom = Math.max(yStart, yEnd)
  // The incoming/outgoing stubs run from where the track turns out to the apex. The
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
}
