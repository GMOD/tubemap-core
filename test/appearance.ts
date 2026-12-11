import { minOf } from '../src/minMax.ts'

import type { TrackCurve } from '../src/types.ts'

type Point = [number, number]

// The top and bottom edges of a curve from curvePaths, each its cubic as points
function cubicEdges(path: string, steps: number) {
  const tokens =
    path.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? []
  const edges: Point[][] = []
  let at: Point = [0, 0]
  let i = 0
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    const command = tokens[i++]
    if (command === 'M') {
      at = [num(), num()]
    } else if (command === 'H') {
      at = [num(), at[1]]
    } else if (command === 'V') {
      at = [at[0], num()]
    } else if (command === 'C') {
      const [x0, y0] = at
      const [x1, y1, x2, y2, x3, y3] = [
        num(),
        num(),
        num(),
        num(),
        num(),
        num(),
      ]
      edges.push(
        Array.from({ length: steps + 1 }, (_, s): Point => {
          const t = s / steps
          const u = 1 - t
          const mix = (a: number, b: number, c: number, d: number) =>
            u * u * u * a +
            3 * u * u * t * b +
            3 * u * t * t * c +
            t * t * t * d
          return [mix(x0, x1, x2, x3), mix(y0, y1, y2, y3)]
        }),
      )
      at = [x3, y3]
    }
  }
  return edges
}

function distanceToPolyline([px, py]: Point, line: readonly Point[]) {
  return minOf(
    line.slice(1).map(([bx, by], k) => {
      const [ax, ay] = line[k]!
      const dx = bx - ax
      const dy = by - ay
      const length = dx * dx + dy * dy
      const t =
        length === 0
          ? 0
          : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length))
      return Math.hypot(px - ax - t * dx, py - ay - t * dy)
    }),
  )
}

// How thick a curve's ribbon is where it is thinnest, across its slope, as a
// share of its width
export function narrowestShare(curve: TrackCurve, steps = 32) {
  const [top, bottom] = cubicEdges(curve.path!, steps)
  return top === undefined || bottom === undefined || curve.width === 0
    ? 1
    : minOf(top.map(p => distanceToPolyline(p, bottom))) / curve.width
}

const share = (n: number) => n.toFixed(2)

function crossingsWithin(curves: readonly TrackCurve[]) {
  const groups = Map.groupBy(curves, c =>
    [c.nodeStart, c.nodeEnd, c.orderStart, c.orderEnd].join(),
  )
  return [...groups.values()].flatMap(group =>
    group.flatMap((a, i) =>
      group
        .slice(i + 1)
        .filter(
          b => a.id !== b.id && (a.yStart - b.yStart) * (a.yEnd - b.yEnd) < 0,
        ),
    ),
  ).length
}

// One line per curve type of a golden layout: how many curves, how thin the
// thinnest is and the tenth percentile, and pairs between the same two places
// that cross, so a change to how tubes draw reads as numbers in a diff
export function appearanceOf(name: string, curves: readonly TrackCurve[]) {
  return [...Map.groupBy(curves, curve => curve.type ?? 'haplotype')]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([type, ofType]) => {
      const shares = ofType
        .map(c => narrowestShare(c))
        .toSorted((a, b) => a - b)
      const crossings = crossingsWithin(ofType)
      return `${name} ${type}: ${ofType.length} curves, thinnest ${share(shares[0]!)}, tenth ${share(shares[Math.floor(shares.length / 10)]!)}${crossings > 0 ? `, ${crossings} crossing` : ''}`
    })
}
