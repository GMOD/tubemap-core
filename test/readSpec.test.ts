import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  facetReads,
  facetSamples,
  facetWalks,
  layoutTopology,
  layoutTubeMap,
  placeFacets,
  placeTubeMap,
} from '../src/layout.ts'
import {
  readTubeMapHost,
  readTubeMapSpec,
  tubeMapHostOf,
  tubeMapSpecOf,
} from '../src/readSpec.ts'
import {
  EVERY_PART_SPEC,
  NODE_WIDTHS,
  READ_PREDICATES,
  TUBE_WIDTHS,
} from '../src/specKeys.ts'

import type { NodeWidth, TubeMapSpec, TubeWidth } from '../src/layout.ts'
import type { InputNode, InputTrack } from '../src/types.ts'

const nodes: InputNode[] = [
  { name: '1', sequenceLength: 1000 },
  { name: '2', sequenceLength: 1 },
  { name: '3', sequenceLength: 300 },
  { name: '4', sequenceLength: 2000 },
]
const tracks: InputTrack[] = [
  { id: 0, name: 'ref#0#chr', sequence: ['1', '2', '4'], sourceTrackID: 0 },
  { id: 1, name: 'a#1#chr', sequence: ['1', '3', '4'], sourceTrackID: 0 },
  {
    id: 2,
    name: 'b#1#chr',
    sequence: ['1', '3', '4'],
    sourceTrackID: 0,
    count: 3,
  },
]
const reads: InputTrack[] = [
  {
    id: 3,
    name: 'r1',
    sequence: ['1', '3'],
    sourceTrackID: 1,
    type: 'read',
    mapping_quality: 30,
    read_group: 'g1',
  },
]

const problemsOf = (spec: unknown) =>
  (readTubeMapSpec(spec).problems ?? []).map(
    ({ path, message }) => `${path} ${message}`,
  )

const hostProblemsOf = (host: unknown) =>
  (readTubeMapHost(host).problems ?? []).map(
    ({ path, message }) => `${path} ${message}`,
  )

const tubeWidth = (strokeWidth: unknown) => ({
  tubes: { encoding: { strokeWidth } },
})
const nodeWidth = (width: unknown) => ({ nodes: { encoding: { width } } })
const filter = (...predicates: unknown[]) => ({ reads: { filter: predicates } })

const tubesAs = (strokeWidth: TubeWidth): TubeMapSpec => ({
  tubes: { encoding: { strokeWidth } },
})
const nodesAs = (width: NodeWidth): TubeMapSpec => ({
  nodes: { encoding: { width } },
})
const laidOut = (spec?: TubeMapSpec) =>
  layoutTubeMap(nodes, tracks, reads, spec)

describe('a spec the layout documents reads clean', () => {
  it('reads the spec stating every part', () => {
    expect(readTubeMapSpec(EVERY_PART_SPEC)).toEqual({ spec: EVERY_PART_SPEC })
    expect(tubeMapSpecOf(EVERY_PART_SPEC)).toBe(EVERY_PART_SPEC)
  })

  it('reads a spec that carries $schema, and lays it out as the spec without it', () => {
    const schemed: TubeMapSpec = {
      $schema: 'https://example.org/tube-map-spec.schema.json',
      ...EVERY_PART_SPEC,
    }
    expect(problemsOf(schemed)).toEqual([])
    expect(laidOut(schemed)).toEqual(laidOut(EVERY_PART_SPEC))
    expect(problemsOf({ $schema: 1 })).toEqual([
      '$schema takes a string, not 1',
    ])
  })

  it('reads an empty spec, and one whose parts are undefined', () => {
    expect(problemsOf({})).toEqual([])
    expect(
      problemsOf({ transform: undefined, tubes: { stat: undefined } }),
    ).toEqual([])
  })

  it.each(NODE_WIDTHS.map(({ spec }) => spec))(
    'reads the node width %j',
    width => {
      expect(problemsOf(nodeWidth(width))).toEqual([])
      expect(problemsOf(nodeWidth({ ...width, field: 'length' }))).toEqual(
        'value' in width ? [expect.stringContaining('field is no key')] : [],
      )
    },
  )

  it.each(TUBE_WIDTHS.map(({ spec }) => spec))(
    'reads the tube width %j',
    width => {
      expect(problemsOf(tubeWidth(width))).toEqual([])
    },
  )

  it.each(READ_PREDICATES.map(({ spec }) => spec))(
    'reads the read predicate %j',
    predicate => {
      expect(problemsOf(filter(predicate))).toEqual([])
    },
  )

  it('reads every spec, width and predicate docs/spec.md shows', () => {
    const page = readFileSync('docs/spec.md', 'utf8')
    const whole = [...page.matchAll(/```json\n([\s\S]*?)```/g)].map(
      ([, json = '']): unknown => JSON.parse(json),
    )
    const widths = (heading: string, part: (width: unknown) => object) =>
      [
        ...(page.split(`### ${heading}`)[1] ?? '')
          .split(/\n#+ /)[0]!
          .matchAll(/^\| `(\{.*?\})` \|/gm),
      ].map(([, json = '']) => part(JSON.parse(json)))
    const shown = [
      ...whole,
      ...widths('Node widths', nodeWidth),
      ...widths('Tube widths', tubeWidth),
      ...widths('Read predicates', filter),
    ]
    expect(whole.length).toBeGreaterThan(0)
    expect(shown.length).toBe(
      whole.length +
        NODE_WIDTHS.length +
        TUBE_WIDTHS.length +
        READ_PREDICATES.length,
    )
    expect(shown.flatMap(problemsOf)).toEqual([])
  })
})

describe('docs/upgrading-to-6.0.md', () => {
  it('shows only specs that read', () => {
    const shown = [
      ...readFileSync('docs/upgrading-to-6.0.md', 'utf8').matchAll(
        /```json\n([\s\S]*?)```/g,
      ),
    ].map(([, json = '']): unknown => JSON.parse(json))
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.flatMap(problemsOf)).toEqual([])
  })
})

describe("docs/spec.md's table of the tube-map dialect", () => {
  const rows = [
    ...(
      readFileSync('docs/spec.md', 'utf8').split(
        '## The tube-map dialect',
      )[1] ?? ''
    )
      .split(/\n## /)[0]!
      .matchAll(/^\| `(\{.*?\})` +\| (reads|refused)/gm),
  ].map(([, json = '', here = '']) => ({ json, here }))

  it('has a row for each word it places', () => {
    expect(rows.length).toBeGreaterThanOrEqual(25)
  })

  it.each(rows)('$here $json', ({ json, here }) => {
    expect(problemsOf(JSON.parse(json)).length === 0).toBe(here === 'reads')
  })
})

describe('a misspelt key or value is named at its path', () => {
  const misspelt: readonly (readonly [object, ...string[]])[] = [
    [
      { tranform: [{ type: 'merge' }] },
      'tranform is no key here: a spec takes $schema, transform, nodes, tubes, reads, walks, facet',
    ],
    [
      { facets: { field: 'sample' } },
      'facets is no key here: a spec takes $schema, transform, nodes, tubes, reads, walks, facet',
    ],
    [{ transform: 'merge' }, 'transform takes a list, not "merge"'],
    [{ transform: ['merge'] }, 'transform[0] takes an object, not "merge"'],
    [
      { transform: [{ type: 'merge' }, { type: 'merged' }] },
      'transform[1].type takes one of "merge", "unstrand", not "merged"',
    ],
    [{ transform: [{}] }, 'transform[0].type is required'],
    [
      { tubes: { stat: 'bands' } },
      'tubes.stat takes one of "identity", "band", not "bands"',
    ],
    [
      { reads: { stat: 'bands' } },
      'reads.stat takes one of "identity", "band", not "bands"',
    ],
    [{ reads: { show: 'no' } }, 'reads.show takes true or false, not "no"'],
    [
      { reads: { filter: { field: 'mapping_quality', gte: 20 } } },
      'reads.filter takes a list, not {"field":"mapping_quality","gte":20}',
    ],
    [
      { reads: { softclips: { show: false } } },
      'reads.softclips is no key here: reads takes show, stat, filter',
    ],
    [{ walks: [{}] }, 'walks[0].name is required'],
    [{ walks: ['HG002#1'] }, 'walks[0] takes an object, not "HG002#1"'],
    [{ walks: [{ name: '' }] }, 'walks[0].name takes a name, not ""'],
    [
      { facet: { field: 'haplotype' } },
      'facet.field takes one of "read_group", "sample_name", "sample", "walk", not "haplotype"',
    ],
    [{ facet: 'sample' }, 'facet takes an object, not "sample"'],
    [{ facet: {} }, 'facet.field is required'],
    [{ nodes: null }, 'nodes takes an object, not null'],
    [
      { nodes: { encoding: { strokeWidth: { value: 3 } } } },
      'nodes.encoding.strokeWidth is no key here: nodes.encoding takes width',
    ],
    [
      nodeWidth({ scale: { type: 'sqrt' } }),
      'nodes.encoding.width.scale.type takes one of "log", "identity", "linear", not "sqrt"',
    ],
    [
      nodeWidth({ field: 'depth' }),
      'nodes.encoding.width.field takes one of "length", not "depth"',
    ],
    [
      nodeWidth({ scale: { type: 'log', domain: [0, 100], range: [0, 1] } }),
      'nodes.encoding.width.scale.domain is no key here: a log or identity scale takes type',
      'nodes.encoding.width.scale.range is no key here: a log or identity scale takes type',
    ],
    [
      nodeWidth({ scale: { domain: [0, 100] } }),
      'nodes.encoding.width.scale.domain is no key here: a log or identity scale takes type',
    ],
    [
      nodeWidth({ value: 84, scale: { type: 'log' } }),
      'nodes.encoding.width.scale is no key here: a width by value takes value',
    ],
    [
      tubeWidth({ field: 'count', scale: { type: 'sqrt' } }),
      'tubes.encoding.strokeWidth.scale.type takes one of "log", "linear", not "sqrt"',
    ],
    [
      tubeWidth({ scale: { domain: [0, 1] } }),
      'tubes.encoding.strokeWidth.scale.domain is no key here: a log scale takes type, invalid',
    ],
    [
      tubeWidth({ field: 'count', scale: { invalid: 9 } }),
      'tubes.encoding.strokeWidth.scale.invalid is no key here: a linear scale takes type, domain, range',
    ],
    [
      { transform: [{ type: 'unstrand' }, { type: 'merge' }] },
      'transform[1] runs once, in the order merge, unstrand',
    ],
    [
      { transform: [{ type: 'merge' }, { type: 'merge' }] },
      'transform[1] runs once, in the order merge, unstrand',
    ],
    [
      tubeWidth({ field: 'count', scale: { type: 'linear', invalid: 9 } }),
      'tubes.encoding.strokeWidth.scale.invalid is no key here: a linear scale takes type, domain, range',
    ],
  ]

  for (const [spec, ...problems] of misspelt) {
    it(JSON.stringify(spec), () => {
      expect(problemsOf(spec)).toEqual(problems)
      expect(() => tubeMapSpecOf(spec)).toThrow(
        `the spec does not read: ${problems.join('; ')}`,
      )
    })
  }

  it('names every problem of a spec at once', () => {
    expect(
      problemsOf({
        tranform: [],
        tubes: { stat: 'bands' },
        facet: { field: 'walks' },
      }),
    ).toHaveLength(3)
  })

  it.each([5, 'merge', null, [], true])('refuses %j for a spec', spec => {
    expect(() => tubeMapSpecOf(spec)).toThrow(
      /^the spec does not read: the spec takes an object, not /,
    )
  })
})

describe('a read predicate that tests nothing is refused', () => {
  const fields =
    '"mapping_quality", "score", "read_group", "sample_name", "name", "is_reverse"'
  const refused: readonly (readonly [unknown, ...string[]])[] = [
    [
      { field: 'mapq', gte: 20 },
      `reads.filter[0].field takes one of ${fields}, not "mapq"`,
    ],
    [{ gte: 20 }, 'reads.filter[0].field is required'],
    [
      { field: 'cigar_string', equal: '10M' },
      `reads.filter[0].field takes one of ${fields}, not "cigar_string"`,
    ],
    [
      { field: 'mapping_quality' },
      'reads.filter[0] takes one or more of gte, gt, lte, lt',
    ],
    [
      { field: 'read_group' },
      'reads.filter[0] takes one of equal, oneOf, noneOf',
    ],
    [
      { field: 'read_group', equal: 'g1', oneOf: ['g2'] },
      'reads.filter[0] takes one of equal, oneOf, noneOf',
    ],
    [
      { field: 'mapping_quality', equal: 60 },
      'reads.filter[0].equal is no key here: a predicate on a number takes field, gte, gt, lte, lt',
      'reads.filter[0] takes one or more of gte, gt, lte, lt',
    ],
    [
      { field: 'read_group', gte: 5 },
      'reads.filter[0].gte is no key here: a predicate on text takes field, equal, oneOf, noneOf',
      'reads.filter[0] takes one of equal, oneOf, noneOf',
    ],
    [
      { field: 'is_reverse', lt: 1 },
      'reads.filter[0].lt is no key here: a predicate on true or false takes field, equal, oneOf, noneOf',
      'reads.filter[0] takes one of equal, oneOf, noneOf',
    ],
    [
      { field: 'mapping_quality', gte: '20' },
      'reads.filter[0].gte takes a number, not "20"',
    ],
    [
      { field: 'score', lt: Number.NaN },
      'reads.filter[0].lt takes a number, not NaN',
    ],
    [
      { field: 'mapping_quality', gte: 20, lte: Number.POSITIVE_INFINITY },
      'reads.filter[0].lte takes a number, not Infinity',
    ],
    [
      { field: 'is_reverse', equal: 'yes' },
      'reads.filter[0].equal takes true or false, not "yes"',
    ],
    [
      { field: 'read_group', equal: 5 },
      'reads.filter[0].equal takes a string, not 5',
    ],
    [
      { field: 'read_group', oneOf: 'g1' },
      'reads.filter[0].oneOf takes a list, not "g1"',
    ],
    [
      { field: 'name', oneOf: ['r1', 2] },
      'reads.filter[0].oneOf[1] takes a string, not 2',
    ],
    [
      'mapping_quality',
      'reads.filter[0] takes an object, not "mapping_quality"',
    ],
  ]

  for (const [predicate, ...problems] of refused) {
    it(JSON.stringify(predicate), () => {
      expect(problemsOf(filter(predicate))).toEqual(problems)
    })
  }

  it('names the predicate of a list that does not read', () => {
    expect(
      problemsOf(
        filter({ field: 'mapping_quality', gte: 20 }, { field: 'score' }),
      ),
    ).toEqual(['reads.filter[1] takes one or more of gte, gt, lte, lt'])
  })
})

describe('a member stated undefined is unset, in the layout as in the reader', () => {
  it('sizes nodes and tubes by the scale beside an undefined value', () => {
    const unset = { value: undefined, scale: { type: 'log' } }
    const spec = {
      nodes: { encoding: { width: unset } },
      tubes: { encoding: { strokeWidth: unset } },
    }
    expect(problemsOf(spec)).toEqual([])
    expect(laidOut(tubeMapSpecOf(spec))).toEqual(laidOut())
  })

  it('keeps the reads a predicate lists beside an undefined equal', () => {
    const spec = filter({
      field: 'read_group',
      equal: undefined,
      oneOf: ['g1'],
    })
    expect(problemsOf(spec)).toEqual([])
    expect(laidOut(tubeMapSpecOf(spec))).toEqual(laidOut())
  })
})

describe('a number that is no size is refused', () => {
  it.each([
    [
      tubeWidth({ value: '6' }),
      'tubes.encoding.strokeWidth.value takes a number of 0 or more, not "6"',
    ],
    [
      tubeWidth({ value: -3 }),
      'tubes.encoding.strokeWidth.value takes a number of 0 or more, not -3',
    ],
    [
      tubeWidth({ value: Number.POSITIVE_INFINITY }),
      'tubes.encoding.strokeWidth.value takes a number of 0 or more, not Infinity',
    ],
    [
      tubeWidth({ scale: { invalid: '10' } }),
      'tubes.encoding.strokeWidth.scale.invalid takes a number of 0 or more, not "10"',
    ],
    [
      tubeWidth({ field: 'count', scale: { type: 'linear', range: [6] } }),
      'tubes.encoding.strokeWidth.scale.range takes 0 then a number of 0 or more, not [6]',
    ],
    [
      tubeWidth({
        field: 'count',
        scale: { type: 'linear', range: [2, 6] },
      }),
      'tubes.encoding.strokeWidth.scale.range takes 0 then a number of 0 or more, not [2,6]',
    ],
    [
      tubeWidth({
        field: 'count',
        scale: { type: 'linear', domain: [0, 0] },
      }),
      'tubes.encoding.strokeWidth.scale.domain takes 0 then a number above 0, not [0,0]',
    ],
    [
      nodeWidth({ value: '84' }),
      'nodes.encoding.width.value takes a number of 0 or more, not "84"',
    ],
    [
      nodeWidth({ field: 'length', scale: { domain: [0, 0] } }),
      'nodes.encoding.width.scale.domain takes 0 then a number above 0, not [0,0]',
    ],
    [
      nodeWidth({ field: 'length', scale: { domain: [0, 100, 200] } }),
      'nodes.encoding.width.scale.domain takes 0 then a number above 0, not [0,100,200]',
    ],
    [
      nodeWidth({ scale: { type: 'linear', domain: 100 } }),
      'nodes.encoding.width.scale.domain takes 0 then a number above 0, not 100',
    ],
  ])('%j', (spec, problem) => {
    expect(problemsOf(spec)).toEqual([problem])
  })

  it.each([
    tubesAs({ value: 0 }),
    tubesAs({ scale: { invalid: 0 } }),
    tubesAs({ field: 'count', scale: { type: 'linear', range: [0, 0] } }),
    nodesAs({ value: 0 }),
  ])('lays out the zero size %j', spec => {
    expect(problemsOf(spec)).toEqual([])
    expect(Object.values(laidOut(spec)!.bounds).every(Number.isFinite)).toBe(
      true,
    )
  })
})

describe("bandage-core's spellings of a tube map", () => {
  it.each([
    [
      { tubes: { stat: 'route' } },
      'tubes.stat takes one of "identity", "band", not "route": a host bundles walks by route before the layout, each bundle a track with its count',
    ],
    [
      { transform: [{ type: 'fold', threshold: 500 }, { type: 'merge' }] },
      'transform[0].type takes one of "merge", "unstrand", not "fold": a fold is graph-fold\'s, which a host runs on the graph before the layout',
      'transform[0].threshold is no key here: transform[0] takes type',
    ],
    [
      tubeWidth({ scale: { type: 'linear', range: [6] } }),
      'tubes.encoding.strokeWidth.scale.range takes 0 then a number of 0 or more, not [6]',
    ],
    [
      { tubes: { sort: 'route', arrows: { show: false } } },
      'tubes.sort is no key here: tubes takes stat, encoding',
      'tubes.arrows is no key here: tubes takes stat, encoding',
    ],
    [
      { tubes: { encoding: { color: { field: 'sample' } } } },
      'tubes.encoding.color is no key here: tubes.encoding takes strokeWidth',
    ],
    [
      { layout: { mode: 'tubemap' } },
      'layout is no key here: a spec takes $schema, transform, nodes, tubes, reads, walks, facet',
    ],
    [
      { facet: { field: 'walk', columns: 2 } },
      'facet.columns is no key here: facet takes field',
    ],
    [
      {
        walks: [{ name: 'a#1', encoding: { color: { field: 'progress' } } }],
      },
      'walks[0].encoding is no key here: walks[0] takes name',
    ],
  ])('refuses %j', (spec, ...problems) => {
    expect(problemsOf(spec)).toEqual(problems)
  })
})

describe('a tube width that states only its scale', () => {
  it('is by count, as one that states the field is', () => {
    const linear = laidOut(tubesAs({ scale: { type: 'linear' } }))
    const log = laidOut(tubesAs({ scale: { type: 'log', invalid: 10 } }))
    expect(linear).toEqual(
      laidOut(tubesAs({ field: 'count', scale: { type: 'linear' } })),
    )
    expect(log).toEqual(
      laidOut(tubesAs({ field: 'count', scale: { type: 'log', invalid: 10 } })),
    )
    expect(linear).not.toEqual(laidOut())
    expect(log).not.toEqual(laidOut())
  })

  it('is linear where the channel states its field and the scale no type, as in bandage-core', () => {
    expect(laidOut(tubesAs({ field: 'count' }))).toEqual(
      laidOut(tubesAs({ scale: { type: 'linear' } })),
    )
    expect(
      laidOut(tubesAs({ field: 'count', scale: { range: [0, 6] } })),
    ).toEqual(laidOut(tubesAs({ scale: { type: 'linear', range: [0, 6] } })))
    expect(laidOut(nodesAs({ field: 'length' }))).toEqual(
      laidOut(nodesAs({ scale: { type: 'linear' } })),
    )
  })

  it('is the default where it states nothing', () => {
    expect(problemsOf(tubeWidth({}))).toEqual([])
    expect(laidOut(tubesAs({}))).toEqual(laidOut())
    expect(laidOut(tubesAs({ scale: {} }))).toEqual(laidOut())
  })

  it('is refused a field it does not have', () => {
    expect(
      problemsOf(tubeWidth({ field: 'depth', scale: { type: 'linear' } })),
    ).toEqual([
      'tubes.encoding.strokeWidth.field takes one of "count", not "depth"',
    ])
  })
})

describe("5.x's words for the haplotypes a track stands for", () => {
  it('refuses a tube width by frequency, naming count', () => {
    expect(problemsOf(tubeWidth({ field: 'frequency' }))).toEqual([
      'tubes.encoding.strokeWidth.field takes one of "count", not "frequency": the field is count since 6.0, as the track field it reads is, which was freq',
    ])
  })

  it('throws naming the track or read that still states freq', () => {
    const counted: object = { freq: 3 }
    const unmigrated = (track: InputTrack): InputTrack => ({
      ...track,
      ...counted,
    })
    expect(() =>
      layoutTubeMap(nodes, [tracks[0]!, unmigrated(tracks[1]!)], reads),
    ).toThrow(
      'Track a#1#chr states freq, which is count since 6.0: the haplotypes a track stands for',
    )
    expect(() =>
      layoutTopology(nodes, tracks, [unmigrated(reads[0]!)]),
    ).toThrow(/^Track r1 states freq, which is count since 6\.0/)
    expect(() =>
      layoutTubeMap(
        nodes,
        [tracks[0]!, unmigrated({ id: 7, sequence: ['1'], sourceTrackID: 0 })],
        reads,
      ),
    ).toThrow(/^Track 7 states freq/)
  })
})

describe('the host options', () => {
  it('reads the options the layout takes', () => {
    const host = {
      charWidth: 9.6,
      focusReadNames: ['r1'],
      panel: { field: 'sample', key: null },
    }
    expect(readTubeMapHost(host)).toEqual({ host })
    expect(tubeMapHostOf(host)).toBe(host)
    expect(
      [
        {},
        { focusReadNames: null },
        { panel: { field: 'read_group', key: 'g1' } },
        { panel: { field: 'sample', reads: true } },
        { panel: { field: 'walk', key: 'a#1#chr' } },
        { panel: { field: 'walk', reads: true } },
      ].flatMap(hostProblemsOf),
    ).toEqual([])
  })

  it.each([
    [
      { charWidth: Number.NaN },
      'charWidth takes a number of 0 or more, not NaN',
    ],
    [{ focusReadNames: 'r1' }, 'focusReadNames takes a list, not "r1"'],
    [{ focusReadNames: [1] }, 'focusReadNames[0] takes a string, not 1'],
    [{ panel: { field: 'sample' } }, 'panel.key is required'],
    [
      { panel: { field: 'read_group', reads: true } },
      'panel.field takes one of "sample", "walk", not "read_group"',
    ],
    [
      { panel: { field: 'walk', key: null } },
      'panel.key takes a name, not null',
    ],
    [
      { charwidth: 9 },
      'charwidth is no key here: a host takes charWidth, focusReadNames, panel',
    ],
  ])('refuses %j', (host, problem) => {
    expect(hostProblemsOf(host)).toEqual([problem])
    expect(() => tubeMapHostOf(host)).toThrow(
      `the host options do not read: ${problem}`,
    )
  })
})

describe('the layout checks what it is given', () => {
  const topology = layoutTopology(nodes, tracks, reads)!
  const misspelt: object = { tubes: { stat: 'bands' } }
  const unfiltered: object = {
    reads: { filter: [{ field: 'mapq', gte: 20 }] },
  }
  const refusal = /^the spec does not read: /

  it('refuses a spec in every function that takes one', () => {
    expect(() => layoutTubeMap(nodes, tracks, reads, misspelt)).toThrow(refusal)
    expect(() => layoutTopology(nodes, tracks, reads, misspelt)).toThrow(
      refusal,
    )
    expect(() => placeTubeMap(topology, unfiltered)).toThrow(refusal)
    expect(() => placeFacets(topology, unfiltered)).toThrow(refusal)
    expect(() => facetReads(topology, 'read_group', unfiltered)).toThrow(
      refusal,
    )
    expect(() => facetSamples(topology, unfiltered)).toThrow(refusal)
    expect(() => facetWalks(topology, unfiltered)).toThrow(refusal)
  })

  it('refuses a filter that kept no read by an operator it did not have', () => {
    const above: object = filter({ field: 'mapping_quality', above: 99 })
    expect(() => placeTubeMap(topology, above)).toThrow(
      'the spec does not read: reads.filter[0].above is no key here: a predicate on a number takes field, gte, gt, lte, lt; reads.filter[0] takes one or more of gte, gt, lte, lt',
    )
  })

  it('takes a whole spec to place, and by its type none of what the topology fixed alone', () => {
    const whole: TubeMapSpec = { reads: { show: true }, tubes: {} }
    expect(placeTubeMap(topology, whole)).toEqual(placeTubeMap(topology))
    // @ts-expect-error the topology has the reads, or has none
    placeTubeMap(topology, { reads: { show: false } })
    // @ts-expect-error the topology measured the tubes
    placeFacets(topology, { tubes: { stat: 'band' } })
  })

  it('refuses host options in every function that takes them', () => {
    const refusal = /^the host options do not read: charWidth takes /
    const host = { charWidth: Number.NaN }
    expect(() => layoutTubeMap(nodes, tracks, reads, {}, host)).toThrow(refusal)
    expect(() => layoutTopology(nodes, tracks, reads, {}, host)).toThrow(
      refusal,
    )
    const unnamed: object = { focusReadNames: 'r1' }
    const unread = /^the host options do not read: focusReadNames takes a list/
    expect(() => placeTubeMap(topology, {}, unnamed)).toThrow(unread)
    expect(() => placeFacets(topology, {}, unnamed)).toThrow(unread)
    expect(() => facetReads(topology, 'read_group', {}, unnamed)).toThrow(
      unread,
    )
    expect(() => facetSamples(topology, {}, unnamed)).toThrow(unread)
    expect(() => facetWalks(topology, {}, unnamed)).toThrow(unread)
  })
})
