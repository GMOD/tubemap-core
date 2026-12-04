import { readFileSync } from 'node:fs'

import { expect, test } from 'vitest'

const sorted = (names: Iterable<string>) => [...names].toSorted()

const [, shape = ''] =
  /export interface TubeMapLayout \{([\s\S]*?)\n\}/.exec(
    readFileSync('src/layout.ts', 'utf8'),
  ) ?? []

const documented = readFileSync('docs/layout.md', 'utf8')
  .split('\n')
  .filter(line => line.startsWith('| `'))
  .flatMap(line =>
    [...(line.split('|')[1] ?? '').matchAll(/`(\w+)`/g)].map(
      ([, field = '']) => field,
    ),
  )

test('docs/layout.md has a row for every field of TubeMapLayout, and for no other', () => {
  expect(sorted(documented)).toEqual(
    sorted(
      [...shape.matchAll(/^ {2}(\w+)\??:/gm)].map(([, field = '']) => field),
    ),
  )
})
