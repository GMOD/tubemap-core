import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { flattenPath } from '../src/geometry.ts'
import { layoutTopology, layoutTubeMap, placeFacets } from '../src/layout.ts'
import { minOf } from '../src/minMax.ts'

import type { TubeMapLayout } from '../src/layout.ts'
import type { InputNode, InputTrack } from '../src/types.ts'

const node = (name: string): InputNode => ({ name, sequenceLength: 10 })
const walk = (id: number, steps: string): InputTrack => ({
  id,
  name: `walk${id}`,
  sourceTrackID: 0,
  sequence: steps.split(' '),
})
const layoutOf = (nodes: string, walks: string[]) =>
  layoutTubeMap(
    nodes.split(' ').map(node),
    walks.map((w, i) => walk(i, w)),
  )!

// A turn's stem, as the box between its bends, and its two rows
interface Turn {
  stem: Box
  rows: Box[]
}
type Box = Record<'xStart' | 'xEnd' | 'yStart' | 'yEnd', number>
const turnsOf = ({ shapes, tracks }: TubeMapLayout) =>
  shapes.turns.map(({ id, xStart, xEnd, yStart, yEnd }): Turn => {
    const { width } = tracks.find(track => track.id === id)!
    const inner = xEnd - Math.sign(xEnd - xStart) * width
    const across = {
      xStart: Math.min(xStart, inner),
      xEnd: Math.max(xStart, inner),
    }
    return {
      stem: {
        xStart: Math.min(inner, xEnd),
        xEnd: Math.max(inner, xEnd),
        yStart,
        yEnd,
      },
      rows: [
        { ...across, yStart, yEnd: yStart + width },
        { ...across, yStart: yEnd - width, yEnd },
      ],
    }
  })

const crosses = (stem: Box, lane: Box) => {
  const x = (stem.xStart + stem.xEnd) / 2
  const y = (lane.yStart + lane.yEnd) / 2
  return lane.xStart < x && lane.xEnd > x && stem.yStart < y && stem.yEnd > y
}
const turnsCrossing = (layout: TubeMapLayout) => {
  const turns = turnsOf(layout)
  return turns.reduce(
    (sum, turn) =>
      sum +
      turns
        .filter(other => other !== turn)
        .flatMap(({ rows }) => rows)
        .filter(row => crosses(turn.stem, row)).length,
    0,
  )
}

describe('tubes that turn around', () => {
  it('ring each other where they turn together', () => {
    const layout = layoutOf('a b c', [
      'a b c',
      'a -b c',
      'a -b c',
      'a -b c',
      'a -b c',
    ])
    expect(turnsOf(layout)).toHaveLength(8)
    expect(turnsCrossing(layout)).toBe(0)
  })

  // the widest band here is 60 px
  it('are as wide all the way round as along their rows', () => {
    const layout = layoutTubeMap(
      ['a', 'b', 'c'].map(node),
      ['a b c', ...Array.from({ length: 6 }, () => 'a -b c')].map((w, i) =>
        walk(i, w),
      ),
      [],
      { tubes: { stat: 'band' } },
    )!
    const widths = new Map(layout.tracks.map(({ id, width }) => [id, width]))
    expect(layout.shapes.turns.length).toBeGreaterThan(0)
    for (const { id, path } of layout.shapes.turns) {
      const points = flattenPath(path)
      // the outer edge runs from the first point to the row's end, the inner
      // one back from there, each with as many points
      const outer = points.slice(0, points.length / 2)
      const inner = points.slice(points.length / 2).toReversed()
      const across = outer.slice(1, -1).map(([x, y]) =>
        minOf(
          inner.slice(1).map(([bx, by], i) => {
            const [ax, ay] = inner[i]!
            const [dx, dy] = [bx - ax, by - ay]
            const t = Math.min(
              Math.max(
                ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1),
                0,
              ),
              1,
            )
            return Math.hypot(x - ax - t * dx, y - ay - t * dy)
          }),
        ),
      )
      expect(minOf(across)).toBeGreaterThan(0.95 * widths.get(id)!)
    }
  })

  // neither tube crosses the gap from b to c, so no lane change widens it
  it('keep clear of the turns facing them across a gap', () => {
    const layout = layoutOf('a b c d', ['a b c d', 'a b -b', '-c c d'])
    const [left, right] = turnsOf(layout)
      .map(({ stem }) => stem)
      .toSorted((one, other) => one.xStart - other.xStart)
    expect(left!.yStart).toBeLessThan(right!.yEnd)
    expect(right!.yStart).toBeLessThan(left!.yEnd)
    expect(left!.xEnd).toBeLessThan(right!.xStart)
  })

  it('share the room beside a column where they share no row', () => {
    const inverted = layoutOf('a b s c', ['a b c', 'a -b c', 'a s c', 'a -s c'])
    const stems = turnsOf(inverted).map(({ stem }) => stem.xStart)
    expect(stems).toHaveLength(4)
    expect(new Set(stems).size).toBe(2)
  })

  it('stand between their column and the lane changes beside it', () => {
    const layout = layoutOf('a b s c', [
      'a b c',
      'a -b c',
      'a -b c',
      'a s c',
      'a s c',
    ])
    const { curves } = layout.shapes
    for (const { stem } of turnsOf(layout)) {
      expect(
        curves.filter(({ xStart, xEnd }) =>
          [stem.xStart, stem.xEnd].some(
            x => x > Math.min(xStart, xEnd) && x < Math.max(xStart, xEnd),
          ),
        ),
      ).toEqual([])
    }
  })

  // panel S1 needs more room beside b than the whole view, which set the gaps
  it('leave the lane changes of a panel room to run forward', () => {
    const names = ['ref', 'S1#0#a', 'S1#0#b', 'S1#0#c', 'S0#0#d']
    const walks = ['a b', 'a1 a1 b b c', 'a a', 'a1 -b b', '-a b c']
    const spec = { tubes: { encoding: { strokeWidth: { value: 6 } } } }
    const topology = layoutTopology(
      ['a', 'a1', 'b', 'c'].map(node),
      walks.map((steps, i) => ({ ...walk(i, steps), name: names[i]! })),
      [],
      spec,
    )!
    const { panels } = placeFacets(topology, {
      ...spec,
      facet: { field: 'sample' },
    })
    expect(panels).toHaveLength(2)
    expect(
      panels
        .flatMap(({ layout }) => layout.shapes.curves)
        .filter(
          ({ orderStart, orderEnd, xStart, xEnd }) =>
            (orderEnd - orderStart) * (xEnd - xStart) < 0,
        ),
    ).toEqual([])
  })

  // 1,437 where turns took their room in the order they were drawn
  it('hardly cross in an inversion of 90 haplotypes', () => {
    const { nodes, tracks }: { nodes: InputNode[]; tracks: InputTrack[] } =
      JSON.parse(
        readFileSync('test/fixtures/hprc-chr14-inversion.json', 'utf8'),
      )
    const layout = layoutTubeMap(nodes, tracks, [], {
      transform: [{ type: 'merge' }],
    })!
    expect(turnsOf(layout).length).toBeGreaterThan(100)
    expect(turnsCrossing(layout)).toBeLessThan(20)
  })
})
