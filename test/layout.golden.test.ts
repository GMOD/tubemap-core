// Golden layouts: every shape and node position layoutTubeMap produces for the
// sequenceTubeMap demo examples and a few bundled graphs, under each option
// that picks a different layout path. The inputs in test/fixtures come from
// scripts/dump-viewer-fixtures.ts. `pnpm test --run -u test/layout.golden.test.ts`
// rewrites the goldens after an intended change.

import { readFileSync } from 'node:fs'

import { beforeAll, describe, expect, it } from 'vitest'

import { curvePaths } from '../src/geometry.ts'
import { layoutTopology, layoutTubeMap, placeFacets } from '../src/layout.ts'
import { linkTracks } from '../src/linkTracks.ts'
import { pushAll } from '../src/pushAll.ts'
import { appearanceOf } from './appearance.ts'

import type { TubeMapLayout, TubeMapSpec } from '../src/layout.ts'
import type { InputLink } from '../src/linkTracks.ts'
import type { InputNode, InputTrack, TrackCurve } from '../src/types.ts'

interface Dataset {
  nodes: InputNode[]
  tracks: InputTrack[]
  reads: InputTrack[]
}

function fixture(name: string): Dataset {
  return JSON.parse(
    readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8'),
  ) as Dataset
}

const MERGE: TubeMapSpec['transform'] = [{ type: 'merge' }]
const LOG_NODES: TubeMapSpec['nodes'] = {
  encoding: { width: { scale: { type: 'log' } } },
}

// The goldens pin sequenceTubeMap's picture, a base per character, unless a
// variant states another width
const byBase = (spec: TubeMapSpec): TubeMapSpec => ({
  nodes: { encoding: { width: { scale: { type: 'identity' } } } },
  ...spec,
})

// `coarsened` bands the reads, or the haplotypes of a graph with no reads
function variants(hasReads: boolean): Record<string, TubeMapSpec> {
  const banded: TubeMapSpec = hasReads
    ? { reads: { stat: 'band' } }
    : { tubes: { stat: 'band' } }
  return {
    default: { transform: MERGE },
    compressed: { transform: MERGE, nodes: LOG_NODES },
    fixed: { transform: MERGE, nodes: { encoding: { width: { value: 84 } } } },
    unmerged: {},
    coarsened: { transform: MERGE, ...banded },
    'coarsened-ignore-strand': {
      transform: [{ type: 'merge' }, { type: 'unstrand' }],
      ...banded,
    },
  }
}

const READ_VARIANTS: Record<string, TubeMapSpec> = {
  'no-reads': { transform: MERGE, reads: { show: false } },
  'banded-haplotypes': { transform: MERGE, tubes: { stat: 'band' } },
  'banded-haplotypes-and-reads': {
    transform: MERGE,
    tubes: { stat: 'band' },
    reads: { stat: 'band' },
  },
}

function describeLayout(layout: TubeMapLayout | undefined) {
  if (layout === undefined) {
    return { layout: 'none' }
  }
  const nodes: object[] = []
  layout.nodes.forEach(({ name, order, x, y, pixelWidth, contentHeight }) => {
    nodes.push({ name, order, x, y, pixelWidth, contentHeight })
  })
  const { rectangles, curves, corners, verticalRectangles } = layout.shapes
  const withoutName = <T extends { name?: string | undefined }>({
    name: _,
    ...rest
  }: T) => rest
  // One banded layer as itself, so a single-layer golden reads as it did
  // before layers
  const coarsenings = Object.values(layout.banded)
  return {
    bounds: layout.bounds,
    maxOrder: layout.maxOrder,
    trackForRuler: layout.trackForRuler ?? null,
    coarsened: coarsenings.length > 1 ? coarsenings : (coarsenings[0] ?? null),
    nodes,
    tracks: layout.tracks.map(t => ({
      id: t.id,
      type: t.type,
      width: t.width,
      reverse: t.is_reverse === true,
    })),
    rectangles: rectangles.map(withoutName),
    curves: [
      ...curvePaths(curves, 'haplotype'),
      ...curvePaths(curves, 'read'),
    ].map(withoutName),
    corners: corners.map(withoutName),
    verticalRectangles: verticalRectangles.map(withoutName),
    bands: [...layout.bandMeta].map(([id, meta]) => ({ id, ...meta })),
  }
}

// One array element per line, so a diff names the shapes that moved
function goldenText(value: Record<string, unknown>): string {
  const entries = Object.entries(value).map(([key, v]) =>
    Array.isArray(v) && v.length > 0
      ? `  ${JSON.stringify(key)}: [\n${v.map(item => `    ${JSON.stringify(item)}`).join(',\n')}\n  ]`
      : `  ${JSON.stringify(key)}: ${JSON.stringify(v)}`,
  )
  return `{\n${entries.join(',\n')}\n}\n`
}

// A variant that lays out the same as an earlier one is pinned as a pointer to
// it, so the files stay one per layout path rather than one per option
function goldens(data: Dataset, specs: Record<string, TubeMapSpec>) {
  const seen = new Map<string, string>()
  return new Map(
    Object.entries(specs).map(([variant, spec]) => {
      const text = goldenText(
        describeLayout(
          layoutTubeMap(data.nodes, data.tracks, data.reads, byBase(spec)),
        ),
      )
      const earlier = seen.get(text)
      if (earlier === undefined) {
        seen.set(text, variant)
      }
      return [
        variant,
        earlier === undefined
          ? text
          : `{ "sameAs": ${JSON.stringify(earlier)} }\n`,
      ]
    }),
  )
}

const appearance: string[] = []

function expectGolden(name: string, text: string | undefined) {
  const { curves }: { curves?: TrackCurve[] } = JSON.parse(text ?? '{}')
  if (curves) {
    pushAll(appearance, appearanceOf(name, curves))
  }
  return expect(text).toMatchFileSnapshot(`layout-golden/${name}.json`)
}

describe('layoutTubeMap golden output', () => {
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const data = fixture(`example-${n}`)
    const hasReads = data.reads.length > 0
    const texts = goldens(data, {
      ...variants(hasReads),
      ...(hasReads ? READ_VARIANTS : {}),
    })
    for (const [variant, text] of texts) {
      it(`example ${n}, ${variant}`, async () => {
        await expectGolden(`example-${n}.${variant}`, text)
      })
    }
  }

  // 2.5 Mb of a coarse tier, which states links and no walks: insertions, skips
  // one inside another and the two links of an inversion
  it('links of the human coarse tier over 17q21.31', async () => {
    const {
      nodes,
      links,
      reference: sequence,
    } = JSON.parse(
      readFileSync(
        new URL('fixtures/coarse-tier/human-17q21.json', import.meta.url),
        'utf8',
      ),
    ) as { nodes: InputNode[]; links: InputLink[]; reference: string[] }
    const reference = { id: 0, name: 'GRCh38', sourceTrackID: 0, sequence }
    await expectGolden(
      'coarse-tier-17q21',
      goldenText(
        describeLayout(
          layoutTubeMap(
            nodes,
            [reference],
            linkTracks(nodes, links, reference),
            { transform: MERGE },
          ),
        ),
      ),
    )
  })

  // A window of NA12878 reads with reverse-strand alignments, which none of
  // the demo examples have
  describe('snp1kg-BRCA1 17:1-100', () => {
    const specs: Record<string, TubeMapSpec> = {
      ...variants(true),
      ...READ_VARIANTS,
      // This GAM's mapping qualities run to 1199, so 500 splits its reads
      'mapq-500': {
        transform: MERGE,
        reads: { filter: [{ field: 'mapping_quality', gte: 500 }] },
      },
    }
    let data: Dataset
    let texts: Map<string, string>

    beforeAll(() => {
      data = fixture('brca1')
      texts = goldens(data, specs)
    })

    it('has reverse-strand reads for the strand paths to act on', () => {
      const layout = layoutTubeMap(data.nodes, data.tracks, data.reads)
      expect(layout?.reads.some(r => r.is_reverse === true)).toBe(true)
    })

    for (const variant of Object.keys(specs)) {
      it(variant, async () => {
        await expectGolden(`brca1.${variant}`, texts.get(variant))
      })
    }
  })
})

// A stack is pinned as one file for the panels' facets, counts and offsets,
// and one per panel in `pinned` (every panel unless given) for its layout
async function expectFacetGoldens(
  name: string,
  data: Dataset,
  spec: TubeMapSpec,
  pinned?: readonly number[],
) {
  const topology = layoutTopology(
    data.nodes,
    data.tracks,
    data.reads,
    byBase(spec),
  )!
  const { panels, bounds } = placeFacets(topology, spec)
  await expectGolden(
    name,
    goldenText({
      bounds,
      panels: panels.map(({ facet, readCount, haplotypeCount, offsetY }) => ({
        facet,
        readCount,
        ...(facet?.field === 'sample' && { haplotypeCount }),
        offsetY,
      })),
    }),
  )
  for (const [i, { layout }] of panels.entries()) {
    if (pinned === undefined || pinned.includes(i)) {
      await expectGolden(
        `${name}.panel-${i}`,
        goldenText(describeLayout(layout)),
      )
    }
  }
}

describe('placeFacets golden output', () => {
  // Example 6's five reads under made-up read groups and samples, since no
  // bundled dataset small enough to pin carries more than one of either
  const data = fixture('example-6')
  const reads = data.reads.map((read, i) => ({
    ...read,
    read_group: [`RG1`, `RG2`, `RG1`, `RG2`, null][i] ?? null,
    sample_name: i < 3 ? 'S1' : 'S2',
  }))
  const specs: Record<string, TubeMapSpec> = {
    'facet-read-group': { transform: MERGE, facet: { field: 'read_group' } },
    'facet-sample': { transform: MERGE, facet: { field: 'sample_name' } },
    'facet-read-group-coarsened': {
      transform: MERGE,
      facet: { field: 'read_group' },
      reads: { stat: 'band' },
    },
    // No demo haplotype has a PanSN name, so they share one panel and the
    // reads take another
    'facet-haplotype-sample': { transform: MERGE, facet: { field: 'sample' } },
  }
  for (const [variant, spec] of Object.entries(specs)) {
    it(`example 6, ${variant}`, async () => {
      await expectFacetGoldens(`example-6.${variant}`, { ...data, reads }, spec)
    })
  }

  // 42 samples with one haplotype each, and reads simulated from three of
  // them in a last panel. The first two sample panels and the reads panel are
  // pinned whole.
  describe('hprc-chrM GRCh38#chrM:245-255', () => {
    let chrM: Dataset
    beforeAll(() => {
      chrM = fixture('hprc-chrM')
    })

    it('carries a PanSN name on every haplotype and a sample on every read', () => {
      expect(chrM.tracks.length).toBeGreaterThan(30)
      expect(
        chrM.tracks.every(t => /^[A-Za-z]+[0-9]+#\d+#/.test(t.name ?? '')),
      ).toBe(true)
      expect(new Set(chrM.reads.map(r => r.sample_name))).toEqual(
        new Set(['HG00438', 'HG00735', 'HG02886']),
      )
    })

    it('facet-haplotype-sample', async () => {
      const spec: TubeMapSpec = { transform: MERGE, facet: { field: 'sample' } }
      const topology = layoutTopology(
        chrM.nodes,
        chrM.tracks,
        chrM.reads,
        byBase(spec),
      )!
      const last = placeFacets(topology, spec).panels.length - 1
      await expectFacetGoldens('hprc-chrM.facet-haplotype-sample', chrM, spec, [
        0,
        1,
        last,
      ])
    })
  })

  // Diploid samples, banded: a band's share of its panel's two haplotypes
  // reads as zygosity. CHM13's panel comes first; HG00438 (heterozygous at
  // the first bubble only) and HG00673 (heterozygous at most) are pinned.
  describe('micb-kir3dl1 GRCh38#chr6:31500700-31500949', () => {
    it('facet-haplotype-sample-banded', async () => {
      const micb = fixture('micb-kir3dl1')
      expect(new Set(micb.tracks.map(t => t.name)).size).toBe(
        micb.tracks.length,
      )
      await expectFacetGoldens(
        'micb-kir3dl1.facet-haplotype-sample-banded',
        micb,
        {
          transform: MERGE,
          facet: { field: 'sample' },
          nodes: LOG_NODES,
          tubes: { stat: 'band' },
        },
        [1, 3],
      )
    })
  })

  // Cut from the gfa-to-tabix walk file, so its nodes have lengths and no
  // bases. 2.6 kb of reference with four structural sites: a 50 bp and a 99 bp
  // insertion, a 74 bp deletion, and an 80 bp deletion beside a 156 bp one.
  // Most haplotypes carry the 99 bp insertion and the 74 bp and 80 bp
  // deletions, so the reference is the minority allele at those three sites.
  describe('hprc-chr15-sv GRCh38#chr15:92768150-92768700', () => {
    let sv: Dataset
    beforeAll(() => {
      sv = fixture('hprc-chr15-sv')
    })

    it('stands for 464 haplotypes, under half of them on the reference walk', () => {
      const count = (tracks: InputTrack[]) =>
        tracks.reduce((sum, t) => sum + (t.count ?? 1), 0)
      expect(count(sv.tracks)).toBe(464)
      expect(count(sv.tracks.slice(0, 1))).toBeLessThan(232)
    })

    it('banded-haplotypes-compressed', async () => {
      await expectGolden(
        'hprc-chr15-sv.banded-haplotypes-compressed',
        goldenText(
          describeLayout(
            layoutTubeMap(sv.nodes, sv.tracks, sv.reads, {
              transform: MERGE,
              nodes: LOG_NODES,
              tubes: { stat: 'band' },
            }),
          ),
        ),
      )
    })
  })

  // The left breakpoint of a 16.5 kb inversion that 439 of the 464 haplotypes
  // carry, cut from the gfa-to-tabix walk file. A cut keeps each haplotype's
  // whole path between the window's ends, so every inverted walk runs through
  // the 16.5 kb block and all 267 distinct walks come to 2.6 MB; the fixture
  // keeps the reference walk, for 20 haplotypes, and the commonest inverted
  // one, for 33. That walk leaves the flank forward and visits most of its
  // nodes in reverse.
  describe('hprc-chr16-inversion GRCh38#chr16:75207100-75207400', () => {
    const banded: TubeMapSpec = {
      transform: MERGE,
      nodes: LOG_NODES,
      tubes: { stat: 'band' },
    }
    let inversion: Dataset
    beforeAll(() => {
      inversion = fixture('hprc-chr16-inversion')
    })

    it('has an alternate that starts on the reference flank and visits most of its nodes in reverse', () => {
      const [reference, alternate] = inversion.tracks
      expect(alternate!.sequence.slice(0, 5)).toEqual(
        reference!.sequence.slice(0, 5),
      )
      expect(
        alternate!.sequence.filter(name => name.startsWith('-')).length,
      ).toBeGreaterThan(alternate!.sequence.length * 0.9)
    })

    it('leaves the flank forward and reverses only the bands behind the breakpoint', () => {
      const layout = layoutTubeMap(
        inversion.nodes,
        inversion.tracks,
        inversion.reads,
        banded,
      )!
      const labels = [...layout.bandMeta.values()].map(m => m.label)
      expect(labels).toContain(
        '33 haplotypes (63%): Node 76235196 → Node 76236408',
      )
      expect(labels.filter(label => /Node -\d+ → Node -/.test(label))).toEqual([
        '33 haplotypes (63%): Node -76235315 → Node -76235314',
        '33 haplotypes (63%): Node -76235314 → Node -76235308',
        '33 haplotypes (63%): Node -76235308 → Node -76235288',
        '33 haplotypes (63%): Node -76235288 → Node -76235287',
        '33 haplotypes (63%): Node -76235287 → Node -76235203',
      ])
    })

    it('banded-haplotypes-compressed', async () => {
      await expectGolden(
        'hprc-chr16-inversion.banded-haplotypes-compressed',
        goldenText(
          describeLayout(
            layoutTubeMap(
              inversion.nodes,
              inversion.tracks,
              inversion.reads,
              banded,
            ),
          ),
        ),
      )
    })
  })
})

// Last, once every golden above has added its lines: how thin each golden's
// tubes draw where they are thinnest, so a change to how they draw shows as
// numbers rather than only as path strings
describe('appearance of the goldens', () => {
  it('pins how thin each draws its tubes', async () => {
    await expect(`${appearance.join('\n')}\n`).toMatchFileSnapshot(
      'layout-appearance.txt',
    )
  })
})
