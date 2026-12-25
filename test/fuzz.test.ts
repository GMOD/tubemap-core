import { describe, expect, it } from 'vitest'

import {
  flip,
  forward,
  isBandId,
  layoutTopology,
  layoutTubeMap,
  placeFacets,
  placeTubeMap,
} from '../src/layout.ts'
import { maxOf } from '../src/minMax.ts'
import { FACET_FIELDS } from '../src/readSpec.ts'
import { basesDrawnOver, basesStated, drawnSequence } from './fuzzBases.ts'
import { fuzzGraph } from './fuzzGraphs.ts'

import type { TubeMapLayout, TubeMapSpec } from '../src/layout.ts'
import type { LayoutNode, TrackRectangle, TrackType } from '../src/types.ts'
import type { FuzzGraph } from './fuzzGraphs.ts'

const SEEDS = Number(process.env.FUZZ_SEEDS ?? 20)
const FIRST_SEED = Number(process.env.FUZZ_FIRST_SEED ?? 1)
const seeds = Array.from({ length: SEEDS }, (_, i) => FIRST_SEED + i)

const MERGE: TubeMapSpec = { transform: [{ type: 'merge' }] }
const BASE_PER_CHARACTER: TubeMapSpec = {
  nodes: { encoding: { width: { scale: { type: 'identity' } } } },
}
const LINEAR: TubeMapSpec = {
  nodes: { encoding: { width: { scale: { type: 'linear' } } } },
}
const UNBANDED: readonly TubeMapSpec[] = [
  {},
  MERGE,
  BASE_PER_CHARACTER,
  { tubes: { encoding: { strokeWidth: { scale: { type: 'linear' } } } } },
  { tubes: { encoding: { strokeWidth: { value: 2.3 } } } },
]
const BANDED: readonly TubeMapSpec[] = [
  { tubes: { stat: 'band' } },
  { reads: { stat: 'band' }, transform: [{ type: 'unstrand' }] },
  { ...MERGE, tubes: { stat: 'band' }, reads: { stat: 'band' } },
]
const LIFTED = [{ name: 'S1' }, { name: 'S2#0#chr1' }, { name: 'ref' }]

const once = <T>(make: () => T) => {
  let made: { value: T } | undefined
  return () => (made ??= { value: make() }).value
}

const placedNodes = (layout: TubeMapLayout) =>
  layout.nodes.filter(node => node.order >= 0)

const columns = (layout: TubeMapLayout) =>
  Map.groupBy(placedNodes(layout), node => node.order)

const horizontal = ({ shapes }: TubeMapLayout) => [
  ...shapes.rectangles,
  ...shapes.turns,
  ...shapes.curves,
]

const coordinates = (layout: TubeMapLayout) => [
  ...horizontal(layout).flatMap(s => [s.xStart, s.xEnd, s.yStart, s.yEnd]),
  ...layout.shapes.curves.map(curve => curve.width),
  ...placedNodes(layout).flatMap(n => [
    n.x,
    n.y,
    n.contentHeight,
    n.pixelWidth,
  ]),
  ...layout.tracks.flatMap(track => track.path.map(seg => seg.y)),
  ...Object.values(layout.bounds),
]

function expectDrawnInsideBounds(layout: TubeMapLayout) {
  const { minX, maxX, minY, maxY } = layout.bounds
  expect(coordinates(layout).filter(n => !Number.isFinite(n))).toEqual([])
  expect(
    layout.shapes.turns.filter(({ path }) =>
      /NaN|Infinity|undefined/.test(path),
    ),
  ).toEqual([])
  expect(
    horizontal(layout).filter(
      s =>
        Math.min(s.xStart, s.xEnd) < minX - 1e-6 ||
        Math.max(s.xStart, s.xEnd) > maxX + 1e-6 ||
        Math.min(s.yStart, s.yEnd) < minY - 1e-6 ||
        Math.max(s.yStart, s.yEnd + ('width' in s ? s.width : 0)) > maxY + 1e-6,
    ),
  ).toEqual([])
}

const stackedOver = (nodes: readonly LayoutNode[]) =>
  nodes
    .toSorted((a, b) => a.y - b.y)
    .flatMap((node, i, sorted) => {
      const above = sorted[i - 1]
      return above && node.y < above.y + Math.max(above.contentHeight, 1)
        ? [`${above.name} over ${node.name} in column ${node.order}`]
        : []
    })

const nodesDrawnOverEachOther = (layout: TubeMapLayout) =>
  [...columns(layout).values()].flatMap(stackedOver)

const overlap = (a: TrackRectangle, b: TrackRectangle) =>
  Math.min(
    Math.min(a.xEnd, b.xEnd) - Math.max(a.xStart, b.xStart),
    Math.min(a.yEnd, b.yEnd) - Math.max(a.yStart, b.yStart),
  )

function drawnOverEachOther(layout: TubeMapLayout, type: TrackType) {
  const drawn = layout.shapes.rectangles.filter(r => r.type === type)
  return drawn.flatMap((a, i) =>
    drawn
      .slice(i + 1)
      .flatMap(b =>
        a.id !== b.id && overlap(a, b) > 0.5 ? [`${a.id} over ${b.id}`] : [],
      ),
  )
}

// Lane changes drawn against the way they go
const curvesDrawnBackwards = ({ shapes }: TubeMapLayout) =>
  shapes.curves.filter(
    ({ orderStart, orderEnd, xStart, xEnd }) =>
      (orderEnd - orderStart) * (xEnd - xStart) < 0,
  )

// Reads and bands that leave a node by the same side, where both draw on
function readsOverlappingAtANode(layout: TubeMapLayout) {
  const ends = layout.reads.flatMap(({ id, width, path }) => {
    const [first, last] = [path[0]!, path.at(-1)!]
    const row = (y: number, side: string) => ({ id, side, y, end: y + width })
    return path.length < 2
      ? []
      : [
          row(first.y!, `${first.node} ${first.isForward}`),
          row(last.y!, `${last.node} ${!last.isForward}`),
        ]
  })
  return [...Map.groupBy(ends, ({ side }) => side).values()].flatMap(rows =>
    rows
      .toSorted((a, b) => a.y - b.y)
      .flatMap((row, i, sorted) => {
        const above = sorted[i - 1]
        return above && row.y < above.end - 1e-3
          ? [`${above.id} over ${row.id} at node ${row.side}`]
          : []
      }),
  )
}

function curvesCrossingBetweenTheSamePlaces(layout: TubeMapLayout) {
  const groups = Map.groupBy(layout.shapes.curves, curve =>
    [
      curve.type,
      curve.nodeStart,
      curve.nodeEnd,
      curve.orderStart,
      curve.orderEnd,
    ].join(),
  )
  return [...groups.values()].flatMap(group =>
    group.flatMap((a, i) =>
      group
        .slice(i + 1)
        .flatMap(b =>
          a.id !== b.id && (a.yStart - b.yStart) * (a.yEnd - b.yEnd) < 0
            ? [`${a.id} crosses ${b.id} from order ${a.orderStart}`]
            : [],
        ),
    ),
  )
}

// The reads that run on one strand of the map, and the same reads with every
// other one stored on the opposite strand. The layout turns the nodes the
// reference first walks backwards, so those count as read the other way.
function readsOfOneStrand({ nodes, tracks, reads }: FuzzGraph) {
  const lengths = new Map(nodes.map(({ name, seq }) => [name, seq.length]))
  const first = new Map(
    tracks[0]!.sequence.toReversed().map(step => [forward(step), step]),
  )
  const strandOf = (step: string) =>
    first.get(forward(step))?.startsWith('-') === true
      ? !step.startsWith('-')
      : step.startsWith('-')
  const forwardReads = reads.flatMap(({ sequenceNew: _, ...read }) =>
    new Set(read.sequence.map(strandOf)).size === 1 ? [read] : [],
  )
  const from = (step: string, offset = 0) =>
    lengths.get(forward(step))! - offset
  const turnedReads = forwardReads.map((read, i) =>
    i % 2 === 0
      ? {
          ...read,
          sequence: read.sequence.map(flip).toReversed(),
          firstNodeOffset: from(
            read.sequence.at(-1)!,
            read.finalNodeCoverLength,
          ),
          finalNodeCoverLength: from(read.sequence[0]!, read.firstNodeOffset),
        }
      : read,
  )
  return { forwardReads, turnedReads }
}

const drawing = ({ shapes, nodes, tracks, bounds }: TubeMapLayout) => ({
  shapes,
  nodes,
  tracks,
  bounds,
})

describe.each(seeds)('graph %i', seed => {
  const graph = fuzzGraph(seed)
  const { nodes, tracks, reads } = graph

  describe.each([...UNBANDED, ...BANDED])('under %j', spec => {
    const laidOut = once(() => layoutTubeMap(nodes, tracks, reads, spec)!)
    const topology = once(() => layoutTopology(nodes, tracks, reads, spec)!)
    const panelsBy = once(() =>
      FACET_FIELDS.map(field => ({
        field,
        faceted: placeFacets(topology(), {
          ...spec,
          facet: { field },
          walks: LIFTED,
        }),
      })),
    )

    it('lays out the same twice and leaves its inputs as they were', () => {
      const before = structuredClone(graph)
      expect(drawing(layoutTubeMap(nodes, tracks, reads, spec)!)).toEqual(
        drawing(laidOut()),
      )
      expect(graph).toEqual(before)
    })

    it('lays out the same whichever way the graph stores a haplotype', () => {
      const storedReverse = (layout: TubeMapLayout) => ({
        ...drawing(layout),
        tracks: layout.tracks.map(track => ({
          ...track,
          isCompletelyReverse: track.isCompletelyReverse === true,
        })),
      })
      for (const turns of [(i: number) => i > 0, (i: number) => i % 2 === 1]) {
        const turned = tracks.map((track, i) =>
          turns(i)
            ? {
                ...track,
                sequence: track.sequence.map(flip).toReversed(),
                isCompletelyReverse: true,
              }
            : track,
        )
        expect(
          storedReverse(layoutTubeMap(nodes, turned, reads, spec)!),
        ).toEqual(storedReverse(laidOut()))
      }
    })

    it('draws the same whichever strand a read is stored on', () => {
      const { forwardReads, turnedReads } = readsOfOneStrand(graph)
      const { shapes, bounds } = layoutTubeMap(
        nodes,
        tracks,
        forwardReads,
        spec,
      )!
      const turned = layoutTubeMap(nodes, tracks, turnedReads, spec)!
      expect(turned.bounds).toEqual(bounds)
      expect(turned.shapes).toEqual(shapes)
    })

    it('draws no lane change between two rows at one height', () => {
      expect(
        laidOut().shapes.curves.filter(
          ({ yStart, yEnd }) => Math.abs(yEnd - yStart) < 1e-6,
        ),
      ).toEqual([])
    })

    it('turns the same haplotypes whatever order they come in', () => {
      const turnedIds = (layout: TubeMapLayout) =>
        layout.tracks
          .filter(track => track.isCompletelyReverse === true)
          .map(track => track.id)
          .toSorted((a, b) => a - b)
      const [first, ...rest] = tracks
      expect(
        turnedIds(
          layoutTubeMap(nodes, [first!, ...rest.toReversed()], reads, spec)!,
        ),
      ).toEqual(turnedIds(laidOut()))
    })

    it('lays out as placing its topology does', () => {
      expect(drawing(placeTubeMap(topology(), spec))).toEqual(
        drawing(laidOut()),
      )
    })

    it('draws finite shapes inside its bounds, in every panel of every facet', () => {
      expectDrawnInsideBounds(laidOut())
      for (const { faceted } of panelsBy()) {
        const bottoms = faceted.panels.map(
          panel => panel.offsetY + panel.layout.bounds.maxY,
        )
        faceted.panels.forEach((panel, i) => {
          expectDrawnInsideBounds(panel.layout)
          expect(
            panel.offsetY + panel.layout.bounds.minY,
          ).toBeGreaterThanOrEqual(bottoms[i - 1] ?? -Infinity)
        })
        expect(maxOf(bottoms)).toBeLessThanOrEqual(faceted.bounds.maxY + 1e-6)
      }
    })

    it('says of every node which nodes it draws, each drawn once', () => {
      const drawn = laidOut().nodes.flatMap(node => [node])
      expect(drawn.map(({ seq }) => seq)).toEqual(
        drawn.map(({ members }) => drawnSequence(members, graph)),
      )
      expect(
        drawn.flatMap(({ members }) => members.map(forward)).toSorted(),
      ).toEqual(nodes.map(({ name }) => name).toSorted())
    })

    it('fills every column, left to right, and stacks the nodes of one clear of each other', () => {
      const layout = laidOut()
      const x = [...columns(layout)]
        .toSorted(([a], [b]) => a - b)
        .map(([order, column]) => ({
          order,
          x: [...new Set(column.map(node => node.x))],
        }))
      expect(x.map(column => column.order)).toEqual(
        Array.from({ length: layout.maxOrder + 1 }, (_, order) => order),
      )
      expect(x.filter(column => column.x.length !== 1)).toEqual([])
      expect(x.map(column => column.x[0]!)).toEqual(
        x.map(column => column.x[0]!).toSorted((a, b) => a - b),
      )
      expect(new Set(x.map(column => column.x[0])).size).toBe(x.length)
      expect(nodesDrawnOverEachOther(layout)).toEqual([])
      for (const { faceted } of panelsBy()) {
        expect(
          faceted.panels.flatMap(panel =>
            nodesDrawnOverEachOther(panel.layout),
          ),
        ).toEqual([])
      }
    })

    it('keeps the order of tubes that curve between the same two places', () => {
      expect(curvesCrossingBetweenTheSamePlaces(laidOut())).toEqual([])
    })

    it('keeps the reads and bands that leave one side of a node in rows of their own', () => {
      expect(readsOverlappingAtANode(laidOut())).toEqual([])
      for (const { faceted } of panelsBy()) {
        expect(
          faceted.panels.flatMap(panel =>
            readsOverlappingAtANode(panel.layout),
          ),
        ).toEqual([])
      }
    })

    it('draws every lane change the way it goes, in every panel of every facet', () => {
      expect(curvesDrawnBackwards(laidOut())).toEqual([])
      for (const { faceted } of panelsBy()) {
        expect(
          faceted.panels.flatMap(panel => curvesDrawnBackwards(panel.layout)),
        ).toEqual([])
      }
    })

    it('keeps haplotypes that end in one gap clear of each other', () => {
      expect(drawnOverEachOther(laidOut(), 'haplotype')).toEqual([])
    })

    it('keeps the haplotypes of a column in lanes of their own', () => {
      const lanes = Map.groupBy(
        laidOut()
          .tracks.filter(track => track.type === 'haplotype')
          .flatMap(({ id, width, path }) =>
            path.map(seg => ({ id, width, order: seg.order, y: seg.y! })),
          ),
        lane => lane.order,
      )
      expect(
        [...lanes.values()].flatMap(column =>
          column
            .toSorted((a, b) => a.y - b.y)
            .filter(
              (lane, i, sorted) =>
                i > 0 &&
                lane.y < sorted[i - 1]!.y + sorted[i - 1]!.width - 1e-6,
            ),
        ),
      ).toEqual([])
    })

    it.runIf(BANDED.includes(spec))(
      'counts every haplotype and read its bands stand for',
      () => {
        const layout = placeTubeMap(topology(), spec)
        const { tubes, reads: readBands } = layout.banded
        const counted = topology().tracks.map(track =>
          Math.max(track.count ?? 1, 1),
        )
        const bands = layout.reads.filter(band => isBandId(band.id))
        expect(bands.map(band => layout.bandMeta.has(band.id))).toEqual(
          bands.map(() => true),
        )
        expect(layout.reads.filter(read => !isBandId(read.id))).toEqual(
          layout.reads.filter(read => !layout.bandMeta.has(read.id)),
        )
        if (tubes) {
          expect(tubes.total).toBe(counted.reduce((sum, n) => sum + n, 0) - 1)
          expect(
            bands.filter(
              ({ haplotypeShare: share }) =>
                share &&
                (share.count > share.total || share.total !== tubes.total),
            ),
          ).toEqual([])
        }
        if (readBands) {
          expect(readBands.total).toBe(topology().reads.length)
          expect(
            bands.filter(
              band =>
                !band.haplotypeShare &&
                layout.bandMeta.get(band.id)!.count > readBands.total,
            ),
          ).toEqual([])
        }
      },
    )

    it.runIf(BANDED.includes(spec))(
      'draws haplotypes in pieces as it does whole ones, and counts each once in a band, its total and its panel',
      () => {
        const pieces = tracks.map((track, i) =>
          i === 0 ? track : { ...track, name: `P${i % 3}#${i % 2}#ctg${i}` },
        )
        const cut = layoutTopology(nodes, pieces, reads, spec)!
        const layout = placeTubeMap(cut, spec)
        const unnamed = <T extends { name?: string | undefined }>(
          shapes: readonly T[],
        ) => shapes.map(shape => ({ ...shape, name: undefined }))
        const drawn = ({ shapes, bounds }: TubeMapLayout) => ({
          rectangles: unnamed(shapes.rectangles),
          curves: unnamed(shapes.curves),
          turns: unnamed(shapes.turns),
          bounds,
        })
        expect(drawn(layout)).toEqual(drawn(laidOut()))
        for (const { haplotypeCount, layout: panel } of [
          ...placeFacets(cut, spec).panels,
          ...placeFacets(cut, { ...spec, facet: { field: 'sample' } }).panels,
        ]) {
          const total = panel.banded.tubes?.total
          expect(total ?? haplotypeCount).toBe(haplotypeCount)
          expect(
            panel.reads.filter(
              ({ haplotypeShare: share }) =>
                share && (share.count < 1 || share.count > haplotypeCount),
            ),
          ).toEqual([])
        }
      },
    )

    it.runIf(UNBANDED.includes(spec))(
      'places each panel of a facet as placeTubeMap places it alone, every read in one',
      () => {
        const focus = {
          focusReadNames:
            seed % 4 === 0
              ? reads.flatMap(({ name }, i) =>
                  name && i % 2 === 0 ? [name] : [],
                )
              : null,
        }
        for (const field of FACET_FIELDS) {
          const { panels } = placeFacets(
            topology(),
            { facet: { field }, walks: LIFTED },
            focus,
          )
          expect(panels.map(panel => panel.readCount)).toEqual(
            panels.map(panel => panel.layout.reads.length),
          )
          expect(panels.reduce((sum, panel) => sum + panel.readCount, 0)).toBe(
            placeTubeMap(topology(), {}, focus).reads.length,
          )
          for (const { facet, layout } of panels) {
            if (facet) {
              expect(
                drawing(
                  placeTubeMap(topology(), {}, { ...focus, panel: facet }),
                ),
              ).toEqual(drawing(layout))
            }
          }
        }
      },
    )
  })

  describe.each([
    {},
    MERGE,
    LINEAR,
    BASE_PER_CHARACTER,
    { ...BASE_PER_CHARACTER, ...MERGE },
  ])('reads under %j', spec => {
    it('gives the reads of a node rows or stretches of their own, in every panel', () => {
      const topology = layoutTopology(nodes, tracks, reads, spec)!
      expect(drawnOverEachOther(placeTubeMap(topology, spec), 'read')).toEqual(
        [],
      )
      for (const field of FACET_FIELDS) {
        expect(
          placeFacets(topology, {
            facet: { field },
            walks: LIFTED,
          }).panels.flatMap(panel => drawnOverEachOther(panel.layout, 'read')),
        ).toEqual([])
      }
    })

    it('draws each read end and edit over the base its input states', () => {
      const drawn = basesDrawnOver(
        layoutTubeMap(nodes, tracks, reads, spec)!,
        graph,
      )
      const stated = basesStated(graph)
      expect(drawn).toEqual(
        new Map([...drawn.keys()].map(id => [id, stated.get(id)])),
      )
    })
  })

  it('keeps every node that stands alone apart under merge, its reads and edits on their bases', () => {
    const marked = nodes.map((node, i) =>
      i % 3 === 0
        ? { ...node, merge: false }
        : i % 3 === 1
          ? { ...node, boxWidth: 33 }
          : node,
    )
    const alone = new Set(
      marked.filter((_, i) => i % 3 < 2).map(({ name }) => name),
    )
    const layout = layoutTubeMap(marked, tracks, reads, MERGE)!
    const drawn = layout.nodes.flatMap(node => [node])
    expect(
      drawn.filter(
        ({ members }) =>
          members.length > 1 && members.some(step => alone.has(forward(step))),
      ),
    ).toEqual([])
    expect(
      drawn.filter(
        ({ boxWidth, pixelWidth }) =>
          boxWidth !== undefined && pixelWidth !== boxWidth,
      ),
    ).toEqual([])
    expectDrawnInsideBounds(layout)
    const stated = basesStated(graph)
    basesDrawnOver(layout, graph).forEach((bases, read) => {
      expect(bases).toEqual(stated.get(read))
    })
  })
})
