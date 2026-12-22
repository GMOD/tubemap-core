import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { layoutTopology, layoutTubeMap, placeFacets } from '../src/layout.ts'

import type { TubeMapLayout } from '../src/layout.ts'
import type { InputNode, InputTrack, TrackRectangle } from '../src/types.ts'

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

// Each turn draws an arm out of its column, a stem and an arm back
interface Turn {
  id: number
  stem: TrackRectangle
  arms: TrackRectangle[]
}
const turnsOf = ({ shapes }: TubeMapLayout) =>
  Array.from({ length: shapes.verticalRectangles.length / 3 }, (_, i): Turn => {
    const [out, stem, back] = shapes.verticalRectangles.slice(3 * i, 3 * i + 3)
    return { id: stem!.id, stem: stem!, arms: [out!, back!] }
  })

const crosses = (stem: TrackRectangle, lane: TrackRectangle) => {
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
        .flatMap(({ arms }) => arms)
        .filter(arm => crosses(turn.stem, arm)).length,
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
