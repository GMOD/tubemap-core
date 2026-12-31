// Haplotypes read left to right wherever the graph lets them: a turn is drawn
// for an inversion or a repeat, and not for the order the haplotypes came in
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { layoutTubeMap } from '../src/layout.ts'

import type { InputNode, InputTrack } from '../src/types.ts'

const walk = (steps: string, id: number): InputTrack => ({
  id,
  name: `walk${id}`,
  sourceTrackID: 0,
  sequence: steps.split(' '),
})
const layoutOf = (walks: readonly string[]) => {
  const names = new Set(walks.join(' ').replaceAll('-', '').split(' '))
  return layoutTubeMap(
    [...names].map(name => ({ name, sequenceLength: 10 })),
    walks.map(walk),
  )!
}

describe('a haplotype turns only where the graph makes it', () => {
  it('draws no turn in a graph without a cycle, whichever haplotype comes first', () => {
    const [reference, ...others] = ['1 6 7', '1 2 3 4 5 6', '4 7'] as const
    for (const walks of [others, others.toReversed()]) {
      expect(layoutOf([reference, ...walks]).shapes.turns).toEqual([])
    }
  })

  it('draws the short tandem repeat of LPA with no turn', () => {
    const { nodes, tracks } = JSON.parse(
      readFileSync(
        new URL('fixtures/lpa-str-empty-orders.json', import.meta.url),
        'utf8',
      ),
    ) as { nodes: InputNode[]; tracks: InputTrack[] }
    const [reference, ...others] = tracks
    for (const rest of [others, others.toReversed()]) {
      const layout = layoutTubeMap(nodes, [reference!, ...rest], [], {
        transform: [{ type: 'merge' }],
      })!
      expect(layout.shapes.turns).toEqual([])
    }
  })

  it.each([
    ['stored as the reference is', ['1 3 4', '-3 -2 -1 4']],
    ['stored on the other strand', ['1 3 4', '-3 2 -1 4']],
  ])(
    'draws an inversion that carries an insertion, %s, with its one turn',
    (_, walks) => {
      expect(layoutOf(walks).shapes.turns).toHaveLength(1)
    },
  )

  it('faces a node one way where haplotypes on both strands visit it', () => {
    expect(layoutOf(['1 2', '1 -3 -2', '2 3 4']).shapes.turns).toHaveLength(1)
  })

  it('turns a node around only where the map then turns less', () => {
    // facing 7 as h1 reads it saves a change of strand and closes a cycle
    expect(
      layoutOf(['1 4', '7 8 4', '4 -7 8']).shapes.turns.length,
    ).toBeLessThanOrEqual(2)
  })

  it('reads a haplotype that never meets the reference left to right', () => {
    const { tracks, shapes } = layoutOf(['1 2', '-4 -5 -6 3'])
    expect(shapes.turns).toEqual([])
    expect(
      tracks
        .find(({ id }) => id === 1)!
        .path.every(({ isForward }) => isForward),
    ).toBe(true)
  })

  it('leaves the columns as they were where every step back is a repeat', () => {
    const layout = layoutOf(['1 2 3 4', '1 2 3 2 3 4'])
    expect(layout.nodes.slice(1).map(({ order }) => order)).toEqual([
      0, 1, 2, 3,
    ])
    expect(layout.shapes.turns).toHaveLength(2)
  })
})
