import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { layoutTubeMap } from '../src/layout.ts'

import type { TubeMapLayout } from '../src/layout.ts'
import type { TubeMapSpec } from '../src/spec.ts'
import type { InputNode, InputTrack } from '../src/types.ts'

const node = (name: string): InputNode => ({ name, sequenceLength: 10 })
const walk = (id: number, steps: string, count?: number): InputTrack => ({
  id,
  name: `walk${id}`,
  sourceTrackID: 0,
  sequence: steps.split(' '),
  ...(count === undefined ? {} : { count }),
})
const layoutOf = (nodes: string, tracks: InputTrack[], spec?: TubeMapSpec) =>
  layoutTubeMap(nodes.split(' ').map(node), tracks, [], spec)!

const pathOf = (layout: TubeMapLayout, id: number) =>
  layout.tracks.find(track => track.id === id)!.path

// Pairs of tubes that swap over between two neighbouring columns
function crossings(layout: TubeMapLayout) {
  const steps = layout.tracks.flatMap(({ id, path }) =>
    path.slice(1).flatMap((to, i) => {
      const from = path[i]!
      const [left, right] = from.order < to.order ? [from, to] : [to, from]
      return right.order - left.order === 1
        ? [{ id, gap: left.order, left: left.y!, right: right.y! }]
        : []
    }),
  )
  return [...Map.groupBy(steps, step => step.gap).values()].flatMap(gap =>
    gap.flatMap((a, i) =>
      gap.slice(i + 1).filter(b => (a.left - b.left) * (a.right - b.right) < 0),
    ),
  ).length
}

describe('the order of the tubes', () => {
  it('starts the tubes in the order their alleles take them, whatever order they are given in', () => {
    const layout = layoutOf('a r s b', [
      walk(0, 'a r b'),
      walk(1, 'a s b'),
      walk(2, 'a r b'),
      walk(3, 'a s b'),
      walk(4, 'a r b'),
      walk(5, 'a s b'),
    ])
    expect(crossings(layout)).toBe(0)
  })

  it('puts a walk that starts late where it goes next', () => {
    const layout = layoutOf('a r s b t u c', [
      walk(0, 'a r b t c'),
      walk(1, 'a s b u c'),
      walk(2, 'a s b u c'),
      walk(3, 'b t c'),
    ])
    expect(crossings(layout)).toBe(0)
  })

  it('leaves tubes that need not cross in the order they were given', () => {
    const layout = layoutOf('a r s b', [
      walk(0, 'a r b'),
      walk(1, 'a r b'),
      walk(2, 'a s b'),
    ])
    const starts = [0, 1, 2].map(id => pathOf(layout, id)[0]!.y!)
    expect(starts).toEqual(starts.toSorted((a, b) => a - b))
  })

  // walk 1 visits t twice over, and no tube is drawn from c to the second visit
  it('counts only the steps it draws as crossing', () => {
    const layout = layoutOf('a b s c r t', [
      walk(0, 'a b c r'),
      walk(1, 'a s c t t'),
      walk(2, 'a s r'),
      walk(3, 'b c t'),
    ])
    expect(crossings(layout)).toBeLessThan(3)
  })

  it('orders tubes of a fraction of a px as it does wide ones', () => {
    const orderAt = (value: number) => {
      const layout = layoutOf(
        'a b s t c u d v',
        [
          walk(0, 'a b c d'),
          walk(1, 't c'),
          walk(2, 'a t u v'),
          walk(3, 'a d'),
        ],
        { tubes: { encoding: { strokeWidth: { value } } } },
      )
      return [0, 1, 2, 3].map(id => pathOf(layout, id).map(({ lane }) => lane))
    }
    expect(orderAt(0.7)).toEqual(orderAt(10))
  })

  // 2,210 when tubes started in input order and followed the column before
  it('crosses few tubes among 91 haplotypes from MICB to KIR3DL1', () => {
    const { nodes, tracks }: { nodes: InputNode[]; tracks: InputTrack[] } =
      JSON.parse(readFileSync('test/fixtures/micb-kir3dl1.json', 'utf8'))
    const layout = layoutTubeMap(nodes, tracks, [], {
      transform: [{ type: 'merge' }],
    })!
    expect(crossings(layout)).toBeLessThan(50)
  })
})

describe('the height of the tubes', () => {
  // walk 1 skips the bubble walks 0 and 2 part in, over a run of columns
  it('runs a tube past a bubble of several columns at one height', () => {
    const layout = layoutOf('a r s b t u c d', [
      walk(0, 'a r b t c d'),
      walk(1, 'a d', 9),
      walk(2, 'a s b u c d'),
      walk(3, 'a s b t c d'),
    ])
    const passing = pathOf(layout, 1).filter(segment => segment.node === null)
    expect(passing.length).toBeGreaterThan(2)
    expect(new Set(passing.map(segment => segment.y)).size).toBe(1)
  })

  it('keeps the reference straight where another tube could move instead for as little', () => {
    for (const reference of ['a r b', 'a s b']) {
      const layout = layoutOf('a r s b', [
        walk(0, reference),
        walk(1, reference === 'a r b' ? 'a s b' : 'a r b'),
      ])
      expect(new Set(pathOf(layout, 0).map(segment => segment.y)).size).toBe(1)
    }
  })
})
