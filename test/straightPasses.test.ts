// A haplotype that skips a large variant passes the small ones inside it at one
// height
import { expect, it } from 'vitest'

import { layoutTubeMap } from '../src/layout.ts'

it('passes the bubbles of an insertion at one height', () => {
  const walks = [
    'a i1 i2 i4 i5 i7 b',
    'a i1 i3 i4 i6 i7 b',
    'a i1 i3 i4 i5 i7 b',
    'a b',
  ]
  const layout = layoutTubeMap(
    [...new Set(walks.join(' ').split(' '))].map(name => ({
      name,
      sequenceLength: 10,
    })),
    walks.map((walk, id) => ({
      id,
      name: `walk${id}`,
      sourceTrackID: 0,
      sequence: walk.split(' '),
    })),
  )!
  const skipping = layout.tracks.find(({ id }) => id === 3)!
  const passed = skipping.path.filter(({ node }) => node === null)
  expect(passed).toHaveLength(5)
  expect(new Set(passed.map(({ y }) => y)).size).toBe(1)
})
