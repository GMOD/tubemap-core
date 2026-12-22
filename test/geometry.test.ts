import { describe, expect, it } from 'vitest'

import { curvePaths, flattenPath, nodeOutlinePath } from '../src/geometry.ts'
import { layoutTubeMap } from '../src/layout.ts'
import { maxOf, minOf } from '../src/minMax.ts'
import { LETTERED_NODE_PAD, NODE_PAD } from '../src/spacing.ts'
import { narrowestShare } from './appearance.ts'

import type { InputNode, InputTrack, TrackCurve } from '../src/types.ts'

const nodes: InputNode[] = [
  { name: '1', seq: 'ACGT' },
  { name: '2', seq: 'A' },
  { name: '3', seq: 'G' },
  { name: '4', seq: 'TTGCA' },
]
const tracks: InputTrack[] = [
  { id: 0, name: 'ref', sequence: ['1', '2', '4'], sourceTrackID: 0 },
  { id: 1, name: 'alt', sequence: ['1', '-3', '4'], sourceTrackID: 0 },
  // turns back through 1, which draws corners
  { id: 2, name: 'inv', sequence: ['1', '2', '-1'], sourceTrackID: 0 },
]

describe('flattenPath', () => {
  it('keeps straight segments as their corners', () => {
    expect(flattenPath('M 0 0 H 10 V 5 L 0 5 Z')).toEqual([
      [0, 0],
      [10, 0],
      [10, 5],
      [0, 5],
    ])
  })

  it('splits a Bézier into the asked steps, ending on its end point', () => {
    const points = flattenPath('M 0 0 C 5 0 5 10 10 10', 4)
    expect(points).toHaveLength(5)
    expect(points[2]).toEqual([5, 5])
    expect(points.at(-1)).toEqual([10, 10])
    expect(flattenPath('M 0 0 Q 10 0 10 10', 2)).toEqual([
      [0, 0],
      [7.5, 2.5],
      [10, 10],
    ])
  })

  it('reads exponents and negative coordinates', () => {
    expect(flattenPath('M -1.5e-3 -2 L .5 3')).toEqual([
      [-0.0015, -2],
      [0.5, 3],
    ])
  })

  it('flattens every curve, corner and node outline a layout makes', () => {
    const layout = layoutTubeMap(nodes, tracks)!
    const paths = [
      ...curvePaths(layout.shapes.curves, 'haplotype').map(c => c.path!),
      ...layout.shapes.corners.map(c => c.path),
    ]
    layout.nodes.forEach(node => paths.push(nodeOutlinePath(node)))
    expect(layout.shapes.corners.length).toBeGreaterThan(0)
    for (const d of paths) {
      const points = flattenPath(d)
      expect(points.length).toBeGreaterThan(2)
      expect(points.flat().every(Number.isFinite)).toBe(true)
    }
  })

  it('rejects a command it does not draw', () => {
    expect(() => flattenPath('M 0 0 A 1 1 0 0 1 2 2')).toThrow(/A/)
  })
})

describe('nodeOutlinePath', () => {
  it('reaches NODE_PAD px past a node’s extent, however narrow a value draws it', () => {
    for (const value of [0, 6, 20]) {
      const layout = layoutTubeMap(nodes, tracks, [], {
        nodes: { encoding: { width: { value } } },
      })!
      const node = layout.nodes[1]!
      const xs = flattenPath(nodeOutlinePath(node)).map(([x]) => x)
      expect([minOf(xs), maxOf(xs)]).toEqual([
        node.x - NODE_PAD,
        node.x + value + NODE_PAD,
      ])
    }
  })

  it('holds the bases hosts write across its top, 14 px high on a baseline 4 px down, where nodes are a base per character', () => {
    const layout = layoutTubeMap(nodes, tracks, [], {
      nodes: { encoding: { width: { scale: { type: 'identity' } } } },
    })!
    const node = layout.nodes[1]!
    const points = flattenPath(nodeOutlinePath(node))
    const xs = points.map(([x]) => x)
    expect(node.pad).toBe(LETTERED_NODE_PAD)
    expect([minOf(xs), maxOf(xs)]).toEqual([
      node.x - LETTERED_NODE_PAD,
      node.x + node.pixelWidth + LETTERED_NODE_PAD,
    ])
    // capitals of a 14 px monospace font are under 10 px high; the stroke is 2 px
    expect(minOf(points.map(([, y]) => y)) + 1).toBeLessThan(node.y + 4 - 10)
  })
})

describe('curvePaths', () => {
  // Reads A → B across a 100 bp node C they skip, each at a base of A, so a
  // read leaving from a base past where the others leave starts its curve late
  const skipped: InputNode[] = ['A', 'C', 'B'].map(name => ({
    name,
    seq: 'ACGT'.repeat(25),
  }))
  const walks: InputTrack[] = [
    { id: 0, name: 'ref', sequence: ['A', 'C', 'B'], sourceTrackID: 0 },
    { id: 1, name: 'alt', sequence: ['A', 'B'], sourceTrackID: 0 },
  ]
  const contains = (poly: [number, number][], [x, y]: [number, number]) =>
    poly.reduce((odd, [xi, yi], i) => {
      const [xj, yj] = poly[(i + poly.length - 1) % poly.length]!
      return yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
        ? !odd
        : odd
    }, false)
  // The area, in half-pixel cells, that two read curves both cover
  const sharedCells = (offsets: number[], covers: number[]) => {
    const layout = layoutTubeMap(
      skipped,
      walks,
      offsets.map((firstNodeOffset, i) => ({
        id: 10 + i,
        type: 'read',
        sequence: ['A', 'B'],
        sourceTrackID: 1,
        firstNodeOffset,
        finalNodeCoverLength: covers[i] ?? 50,
      })),
      { nodes: { encoding: { width: { value: 84 } } } },
    )!
    const covered = curvePaths(layout.shapes.curves, 'read').map(curve => {
      const poly = flattenPath(curve.path!, 64)
      const cells = new Set<string>()
      for (let x = Math.floor(curve.xStart); x <= curve.xEnd; x += 0.5) {
        for (
          let y = Math.floor(Math.min(curve.yStart, curve.yEnd));
          y <= Math.max(curve.yStart, curve.yEnd) + curve.width;
          y += 0.5
        ) {
          if (contains(poly, [x, y])) {
            cells.add(`${x},${y}`)
          }
        }
      }
      return cells
    })
    return covered.flatMap((cells, i) =>
      covered.slice(i + 1).map(other => cells.intersection(other).size),
    )
  }

  it('draws thin tubes thin across a wide gap, however many change lanes', () => {
    const curves = Array.from({ length: 8 }, (_, i): TrackCurve => ({
      xStart: 0,
      xEnd: 4000,
      yStart: 4 * i,
      yEnd: 900 + 4 * i,
      width: 4,
      id: i,
      type: 'haplotype',
      nodeStart: 1,
      nodeEnd: 2,
      orderStart: 0,
      orderEnd: 1,
    }))
    for (const { path } of curvePaths(curves, 'haplotype')) {
      const points = flattenPath(path!)
      const next = (i: number) => points[(i + 1) % points.length]!
      const area = points.reduce(
        (sum, [x, y], i) => sum + (x * next(i)[1] - next(i)[0] * y) / 2,
        0,
      )
      const around = points.reduce(
        (sum, [x, y], i) => sum + Math.hypot(next(i)[0] - x, next(i)[1] - y),
        0,
      )
      expect(Math.abs(area) / (around / 2)).toBeLessThan(5)
    }
  })

  it('keeps the curves of a gap clear of each other where reads leave from a base past the others', () => {
    expect(sharedCells([0, 10, 20, 30, 97, 98], []).filter(n => n > 2)).toEqual(
      [],
    )
  })

  it('keeps them clear where reads arrive short of the others', () => {
    expect(
      sharedCells([0, 10, 20, 30, 40, 50], [50, 50, 50, 50, 1, 2]).filter(
        n => n > 2,
      ),
    ).toEqual([])
  })

  // Tubes changing lanes across a 60 px gap, stacked edge to edge
  const stacked = (count: number, rise: number, width: number) =>
    curvePaths(
      Array.from({ length: count }, (_, id): TrackCurve => ({
        xStart: 0,
        xEnd: 60,
        yStart: id * width,
        yEnd: id * width + rise,
        width,
        id,
        type: 'read',
        nodeStart: 1,
        nodeEnd: 2,
        orderStart: 0,
        orderEnd: 1,
      })),
      'read',
    )
  const thinnest = (curves: TrackCurve[]) =>
    minOf(curves.map(c => narrowestShare(c)))

  it.each(
    [7, 15, 40].flatMap(width => [30, 60, 120].map(rise => [width, rise])),
  )(
    'keeps a lone %i px tube seven eighths wide on its diagonal, %i px over its gap',
    (width, rise) => {
      expect(thinnest(stacked(1, rise, width))).toBeGreaterThanOrEqual(0.875)
    },
  )

  it.each(
    [2, 3, 4, 5, 6].flatMap(count => [30, 60].map(rise => [count, rise])),
  )(
    'keeps a group of %i tubes 0.85 wide on their diagonal, %i px over their gap',
    (count, rise) => {
      expect(thinnest(stacked(count, rise, 7))).toBeGreaterThanOrEqual(0.85)
    },
  )
})
