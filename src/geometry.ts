// SVG path data for the shapes a layout leaves as coordinates: a curve's
// ribbon and a node's rounded outline. Both are strings so the same geometry
// draws as an SVG `d` attribute or, through Path2D, on a canvas, and
// flattenPath turns either into points for a renderer that fills polygons.
import { groupBy } from './groupBy.ts'

import type { Node, TrackCurve, TrackType } from './types.ts'

function compareLanes(a: TrackCurve, b: TrackCurve): number {
  return a.yStart - b.yStart || a.yEnd - b.yEnd
}

// Where a curve leaves and enters: a node, or a gap at an order slot
function curveEnds(curve: TrackCurve): [number, number, number, number] {
  return [
    curve.nodeStart ?? -1,
    curve.nodeEnd ?? -1,
    curve.nodeStart === null ? curve.orderStart : -1,
    curve.nodeEnd === null ? curve.orderEnd : -1,
  ]
}

function compareTuples(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i += 1) {
    const d = a[i]! - b[i]!
    if (d !== 0) {
      return d
    }
  }
  return 0
}

// Where a cubic with both control points at one x is steepest, it is 3/4 of
// the way from the ends' mean x to that control x
const STEEP_SHARE = 0.75
// The most of a gap a group's steep stretch may spread over, so its edges keep
// some of the turn
const MAX_SPREAD = 0.8

// How far apart, as shares of the gap, each curve of a group puts its top and
// bottom edges' control points. A ribbon whose edges turn at one x is only as
// thick across as its width times the cosine of its slope, which on a steep
// lane change is a hairline; with its outer edge turning late and its inner
// edge early, its steep stretch keeps its width, or as much as the gap allows.
// Spreads add up across a group, each curve's bottom edge the next one's top,
// so a group of more than five that keeps its order spreads no more in all
// than its widest curve would alone, and flows as one bundle rather than
// shearing; one that changes order keeps sequenceTubeMap's 0.4 in all, so
// its curves do not all cross at one x. The reference takes what it needs
// first, so its line stays legible where a wide tube shares its gap.
function spreads(
  group: readonly TrackCurve[],
  groupSpan: number,
  gapWidth: number,
) {
  const span = Math.min(groupSpan, gapWidth)
  const large = group.length > 5
  const keepsOrder = group.every(
    (c, i) => i === 0 || c.yEnd >= group[i - 1]!.yEnd,
  )
  const floor = large && !keepsOrder ? 0.4 / group.length : 0
  const wanted = group.map(c => {
    const rise = Math.abs(c.yEnd - c.yStart)
    return span === 0
      ? 0
      : Math.max(
          floor,
          ((rise / Math.hypot(rise, span)) *
            Math.min(c.width, MAX_SPREAD * STEEP_SHARE * span)) /
            (STEEP_SHARE * span),
        )
  })
  const most = large && keepsOrder ? Math.max(0, ...wanted) : MAX_SPREAD
  const sum = (pick: (c: TrackCurve) => boolean) =>
    wanted.reduce((total, w, i) => total + (pick(group[i]!) ? w : 0), 0)
  const reference = sum(c => c.reference === true)
  const others = sum(c => c.reference !== true)
  const referenceScale = reference > most ? most / reference : 1
  const room = most - reference * referenceScale
  const othersScale = others > room ? room / others : 1
  return wanted.map(
    (w, i) => w * (group[i]!.reference ? referenceScale : othersScale),
  )
}

export interface CurvePathOptions {
  // The most px a gap between columns draws across, where the drawing squeezes
  // the layout's x, as a reference axis does; a curve's steepness is judged at
  // that width
  gapWidth?: number
}

// The curves of one track type in draw order, each with its `path` set. Curves
// between the same pair of nodes, or gaps, form a group whose control points
// fan out top to bottom, so a bundle of tracks changing lanes together stays
// parallel rather than crossing at one x, and each curve's bottom edge is the
// next one's top edge. A read can leave a node from its first base a little
// past where the others leave, or arrive short of where they arrive at its last
// base; the group turns between the innermost of those, and each curve runs
// straight along its own lane to its own ends.
export function curvePaths(
  curves: readonly TrackCurve[],
  type: TrackType | undefined,
  { gapWidth = Infinity }: CurvePathOptions = {},
): TrackCurve[] {
  const groupedCurves = groupBy(
    curves.filter(curve => curve.type === type),
    curve => curveEnds(curve).join(','),
  )

  groupedCurves.forEach(curveGroup => {
    curveGroup.sort(compareLanes)
    const first = curveGroup[0]!
    const rightward = first.xEnd >= first.xStart
    const gapStart = (rightward ? Math.max : Math.min)(
      ...curveGroup.map(c => c.xStart),
    )
    const gapEnd = (rightward ? Math.min : Math.max)(
      ...curveGroup.map(c => c.xEnd),
    )
    const spread = spreads(curveGroup, Math.abs(gapEnd - gapStart), gapWidth)
    // share of the gap at which a boundary between the group's tubes turns,
    // for a curve that rises; one that falls turns at its complement
    let adjustValue = 0.5 - spread.reduce((sum, s) => sum + s, 0) / 2
    const along = (from: number, to: number) => (from === to ? '' : ` H ${to}`)

    curveGroup.forEach((curve, i) => {
      const at = (share: number) =>
        gapStart +
        (gapEnd - gapStart) * (curve.yStart < curve.yEnd ? 1 - share : share)
      const xAdjusted = at(adjustValue)
      adjustValue += spread[i]!
      // the bottom edge, on the way back, parallel to the next curve's top
      const xNextAdjusted = at(adjustValue)
      const bottomStart = curve.yStart + curve.width
      const bottomEnd = curve.yEnd + curve.width
      curve.path = [
        `M ${curve.xStart} ${curve.yStart}`,
        along(curve.xStart, gapStart),
        ` C ${xAdjusted} ${curve.yStart} ${xAdjusted} ${curve.yEnd} ${gapEnd} ${curve.yEnd}`,
        along(gapEnd, curve.xEnd),
        ` V ${bottomEnd}`,
        along(curve.xEnd, gapEnd),
        ` C ${xNextAdjusted} ${bottomEnd} ${xNextAdjusted} ${bottomStart} ${gapStart} ${bottomStart}`,
        along(gapStart, curve.xStart),
        ' Z',
      ].join('')
    })
  })

  // One flat list ordered by group, then by the within-group sort
  return [...groupedCurves.values()]
    .sort((a, b) => compareTuples(curveEnds(a[0]!), curveEnds(b[0]!)))
    .flat()
}

// The outline that path data from curvePaths, nodeOutlinePath or a corner
// traces, as points, for a renderer that fills polygons rather than paths.
// Each Bézier becomes `steps` straight pieces; the closing Z adds no point.
export function flattenPath(d: string, steps = 16): [number, number][] {
  const tokens = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? []
  const points: [number, number][] = []
  let x = 0
  let y = 0
  let i = 0
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    const command = tokens[i++]
    if (command === 'M' || command === 'L') {
      x = num()
      y = num()
      points.push([x, y])
    } else if (command === 'H') {
      x = num()
      points.push([x, y])
    } else if (command === 'V') {
      y = num()
      points.push([x, y])
    } else if (command === 'C') {
      const [x1, y1, x2, y2, x3, y3] = [
        num(),
        num(),
        num(),
        num(),
        num(),
        num(),
      ]
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps
        const u = 1 - t
        const a = u * u * u
        const b = 3 * u * u * t
        const c = 3 * u * t * t
        const e = t * t * t
        points.push([
          a * x + b * x1 + c * x2 + e * x3,
          a * y + b * y1 + c * y2 + e * y3,
        ])
      }
      x = x3
      y = y3
    } else if (command === 'Q') {
      const [x1, y1, x2, y2] = [num(), num(), num(), num()]
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps
        const u = 1 - t
        points.push([
          u * u * x + 2 * u * t * x1 + t * t * x2,
          u * u * y + 2 * u * t * y1 + t * t * y2,
        ])
      }
      x = x2
      y = y2
    } else if (command !== 'Z') {
      throw new Error(`flattenPath: unsupported path command ${command}`)
    }
  }
  return points
}

// A node's outline: a rounded box 9 units outside the node's x extent and its
// content height, the tracks through it inside.
export function nodeOutlinePath(node: Node): string {
  // top left arc
  let d = `M ${node.x - 9} ${node.y} Q ${node.x - 9} ${node.y - 9} ${
    node.x
  } ${node.y - 9}`
  let x = node.x
  let y = node.y - 9

  // top straight
  if (node.pixelWidth > 0) {
    x += node.pixelWidth
    d += ` L ${x} ${y}`
  }

  // top right arc
  d += ` Q ${x + 9} ${y} ${x + 9} ${y + 9}`
  x += 9
  y += 9

  // right straight
  if (node.contentHeight > 0) {
    y += node.contentHeight
    d += ` L ${x} ${y}`
  }

  // bottom right arc
  d += ` Q ${x} ${y + 9} ${x - 9} ${y + 9}`
  x -= 9
  y += 9

  // bottom straight
  if (node.pixelWidth > 0) {
    x -= node.pixelWidth
    d += ` L ${x} ${y}`
  }

  // bottom left arc
  d += ` Q ${x - 9} ${y} ${x - 9} ${y - 9}`
  x -= 9
  y -= 9

  // left straight
  if (node.contentHeight > 0) {
    y -= node.contentHeight
    d += ` L ${x} ${y}`
  }
  return d
}
