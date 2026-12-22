import { describe, expect, it } from 'vitest'

import { layoutTubeMap } from '../src/layout.ts'
import { linkTracks } from '../src/linkTracks.ts'
import { flip, forward } from '../src/strand.ts'

import type { InputLink } from '../src/linkTracks.ts'
import type { InputNode, InputTrack } from '../src/types.ts'

const LENGTH = 10
const nodesOf = (names: string): InputNode[] =>
  names.split(' ').map(name => ({ name, sequenceLength: LENGTH }))
const linksOf = (links: string): InputLink[] =>
  links.split(' ').map(link => {
    const [source = '', target = ''] = link.split('>')
    return { source, target }
  })
const reference: InputTrack = {
  id: 0,
  name: 'ref',
  sourceTrackID: 0,
  sequence: ['r1', 'r2', 'r3', 'r4', 'r5'],
}
const NODES = nodesOf('r1 r2 r3 r4 r5 a b c')
const BACKBONE = 'r1>r2 r2>r3 r3>r4 r4>r5'
const drawn = (links: string) =>
  linkTracks(NODES, linksOf(`${BACKBONE} ${links}`), reference).map(
    ({ name, firstNodeOffset, finalNodeCoverLength }) => [
      name,
      firstNodeOffset,
      finalNodeCoverLength,
    ],
  )

const key = (source: string, target: string) =>
  [`${source}>${target}`, `${flip(target)}>${flip(source)}`].sort()[0]!
const stepKeys = ({ sequence }: InputTrack) =>
  sequence.slice(1).map((step, i) => key(sequence[i]!, step))

// The tracks some chain of tracks connects to the reference, which the layout
// keeps; it leaves an island out
function joinedToReference(tracks: InputTrack[]) {
  const reached = new Set(reference.sequence)
  let joined: InputTrack[] = []
  for (let grew = true; grew;) {
    const now = tracks.filter(({ sequence }) =>
      sequence.some(step => reached.has(forward(step))),
    )
    grew = now.length > joined.length
    joined = now
    for (const step of now.flatMap(track => track.sequence)) {
      reached.add(forward(step))
    }
  }
  return joined
}

describe('linkTracks', () => {
  it('draws nothing for the links the reference takes', () => {
    expect(linkTracks(NODES, linksOf(BACKBONE), reference)).toEqual([])
  })

  it('joins an allele of several nodes into one track, from edge to edge of the reference', () => {
    expect(drawn('r1>a b>r4 a>b')).toEqual([['>r1>a>b>r4', LENGTH, 0]])
  })

  it('draws a deletion as a track with no node of its own', () => {
    expect(drawn('r1>r5')).toEqual([['>r1>r5', LENGTH, 0]])
  })

  it('reads a link the way the reference runs, whichever way it is stated', () => {
    expect(drawn('-r4>-a -a>-r2')).toEqual([['>r2>a>r4', LENGTH, 0]])
  })

  it('draws the two links of an inversion', () => {
    expect(drawn('r1>-r4 -r2>r5').map(([name]) => name)).toEqual([
      '>r1<r4',
      '<r2>r5',
    ])
  })

  it('stops the second way out of a branching allele at its edge', () => {
    expect(drawn('r1>a a>b a>c b>r5 c>r5')).toEqual([
      ['>r1>a>b>r5', LENGTH, 0],
      ['<r5<c<a', LENGTH, 0],
    ])
  })

  it('runs through a node that leads nowhere, and one no reference node reaches', () => {
    expect(drawn('r2>a')).toEqual([['>r2>a', LENGTH, LENGTH]])
    expect(drawn('b>c')).toEqual([['>b>c', 0, LENGTH]])
  })

  it('draws a loop of an allele on itself', () => {
    expect(drawn('r1>a a>a a>r3')).toEqual([['>r1>a>a>r3', LENGTH, 0]])
  })

  it('numbers the tracks from the reference, or from the id it is given', () => {
    const ids = (options?: { firstId?: number }) =>
      linkTracks(NODES, linksOf('r1>r3 r2>r4'), reference, options).map(
        track => track.id,
      )
    expect(ids()).toEqual([1, 2])
    expect(ids({ firstId: 40 })).toEqual([40, 41])
  })

  it('names the unknown node a link joins', () => {
    expect(() => drawn('r1>z')).toThrow('unknown node z')
  })

  it('follows an allele of more nodes than a call takes arguments', () => {
    const count = 140_000
    const names = Array.from({ length: count }, (_, i) => `n${i}`)
    const tracks = linkTracks(
      [...NODES, ...names.map(name => ({ name, sequenceLength: 1 }))],
      names.map((name, i) => ({
        source: i === 0 ? 'r1' : `n${i - 1}`,
        target: name,
      })),
      reference,
    )
    expect(tracks.map(track => track.sequence.length)).toEqual([count + 1])
  }, 30_000)

  // took minutes when each way out was looked for among those already drawn
  it('draws 10,000 alleles between the same two nodes', () => {
    const names = Array.from({ length: 10_000 }, (_, i) => `n${i}`)
    const tracks = linkTracks(
      [...NODES, ...names.map(name => ({ name, sequenceLength: 1 }))],
      names.flatMap(name => linksOf(`r1>${name} ${name}>r3`)),
      reference,
    )
    expect(tracks.map(track => track.name)).toEqual(
      names.map(name => `>r1>${name}>r3`),
    )
  })

  it('draws every link of 300 random graphs once, runs through every node off the reference, and lays out', () => {
    let seed = 7
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % n
    }
    const alts = ['a', 'b', 'c', 'd', 'e', 'f']
    const nodes = nodesOf(`r1 r2 r3 r4 r5 ${alts.join(' ')}`)
    const names = nodes.map(node => node.name)
    const step = () =>
      `${random(4) === 0 ? '-' : ''}${names[random(names.length)]!}`
    for (let graph = 0; graph < 300; graph += 1) {
      const links = [
        ...linksOf(BACKBONE),
        ...Array.from({ length: random(16) }, () => ({
          source: step(),
          target: step(),
        })),
      ]
      const tracks = linkTracks(nodes, links, reference)
      const wanted = new Set(links.map(l => key(l.source, l.target)))
      for (const taken of stepKeys(reference)) {
        wanted.delete(taken)
      }
      expect(tracks.flatMap(stepKeys).toSorted()).toEqual(
        [...wanted].toSorted(),
      )

      const through = new Set(
        tracks
          .flatMap(({ sequence, firstNodeOffset, finalNodeCoverLength }) =>
            sequence.filter(
              (_, i) =>
                (i > 0 || firstNodeOffset === 0) &&
                (i < sequence.length - 1 || finalNodeCoverLength === LENGTH),
            ),
          )
          .map(forward),
      )
      const reached = new Set(
        [...wanted].flatMap(link => link.split('>').map(forward)),
      )
      expect(
        alts.filter(name => reached.has(name) !== through.has(name)),
      ).toEqual([])

      const layout = layoutTubeMap(nodes, [reference], tracks, {
        transform: [{ type: 'merge' }],
      })!
      expect(layout.reads.map(read => read.id).toSorted()).toEqual(
        joinedToReference(tracks)
          .map(track => track.id)
          .toSorted(),
      )
      expect(Object.values(layout.bounds).every(Number.isFinite)).toBe(true)
    }
  })
})
