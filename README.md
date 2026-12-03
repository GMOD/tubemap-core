# @jbrowse/tubemap-core

sequenceTubeMap's layout: graph nodes and paths (and reads) in, tube map shapes
out. No DOM, d3 or React.

```sh
pnpm add @jbrowse/tubemap-core
```

Versions 0.1.0 and 0.2.0 also went out as `@gmod/tubemap-core`, which is
deprecated; install this name instead.

```ts
import { layoutTubeMap } from '@jbrowse/tubemap-core'

const layout = layoutTubeMap(
  [
    { name: '1', seq: 'ACGT' },
    { name: '2', seq: 'A' },
    { name: '3', seq: 'G' },
    { name: '4', seq: 'TTGCA' },
  ],
  [
    { id: 0, name: 'ref', sequence: ['1', '2', '4'], sourceTrackID: 0 },
    { id: 1, name: 'alt', sequence: ['1', '3', '4'], sourceTrackID: 0 },
  ],
  [], // reads
  {
    transform: [{ type: 'merge' }],
    nodes: { encoding: { width: { scale: { type: 'log' } } } },
  },
)
```

- Track 0 is the reference; `-name` is a reverse visit
- A node without `seq` needs `sequenceLength`

## What `layoutTubeMap` returns

A `TubeMapLayout`, or `undefined` when no visible track is left. Every
coordinate is in layout pixels, x rightward and y downward.

| Field                       | Holds                                                                                                                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shapes`                    | What to draw: `rectangles` (straight tube segments), `curves` (tubes changing lane between nodes), `corners` and `verticalRectangles` (inversions). Each shape has coordinates and its track's `id` |
| `nodes`                     | The placed nodes, with `x`, `y`, `pixelWidth`, `contentHeight`, `order` and the `tracks` through each. Indexed from 1, with a hole at 0                                                             |
| `tracks`                    | The haplotype tracks and placed reads, each with its `path` and `width`. A shape's `id` matches its track's `id`                                                                                    |
| `reads`                     | The placed reads alone                                                                                                                                                                              |
| `bounds`                    | `{ minX, maxX, minY, maxY }` around everything drawn; size the SVG `viewBox` from it                                                                                                                |
| `nodeMap`                   | Node name to index in `nodes`                                                                                                                                                                       |
| `maxOrder`, `trackForRuler` | The count of horizontal order slots, and the name of the track a ruler takes coordinates from                                                                                                       |
| `banded`, `bandMeta`        | The `Banding` of each part drawn with `stat: 'band'`, and the label of every band; both are empty when no part bands                                                                                |

For the example above:

```ts
layout.bounds
// { minX: 0, maxX: 185.57, minY: 10, maxY: 85 }

layout.nodes[1]
// { name: '1', seq: 'ACGT', x: 20, y: 20, pixelWidth: 17, contentHeight: 30,
//   order: 0, tracks: [0, 1], successors: [2, 3], ... }

layout.shapes.rectangles[0]
// { xStart: 0, yStart: 35, xEnd: 37, yEnd: 49, id: 1, name: 'alt',
//   type: 'haplotype' }
```

- Each shape holds its track's `id` and no color, so a recolor needs no new
  layout
- A rectangle its track travels right to left has `reverse: true`, as the run
  through an inversion does, so a renderer can draw direction marks
- `layout.nodes` has a hole at index 0, so iterate it with `forEach` or
  `filter`, not `for...of` or `find`

### Drawing the layout

- `curvePaths(curves, type)` fills in each curve's SVG `path`
- `nodeOutlinePath(node)` returns a node's box as path data (`new Path2D(d)` on
  a canvas)
- A renderer that squeezes the layout's x between columns passes the widest gap
  it draws, in px, as `curvePaths(curves, type, { gapWidth })`, so steep curves
  keep their width

The code below draws the example as SVG with these functions:

```ts
import { curvePaths, nodeOutlinePath } from '@jbrowse/tubemap-core'

const colors = ['#1f77b4', '#ff7f0e'] // by track id
const { minX, maxX, minY, maxY } = layout.bounds
const parts: string[] = []
for (const r of layout.shapes.rectangles) {
  const w = r.xEnd - r.xStart + 1
  const h = r.yEnd - r.yStart + 1
  parts.push(
    `<rect x="${r.xStart}" y="${r.yStart}" width="${w}" height="${h}" fill="${colors[r.id]}"/>`,
  )
}
for (const c of curvePaths(layout.shapes.curves, 'haplotype')) {
  parts.push(`<path d="${c.path}" fill="${colors[c.id]}"/>`)
}
layout.nodes.forEach(node => {
  parts.push(`<path d="${nodeOutlinePath(node)}" fill="none" stroke="black"/>`)
})
const svg = `<svg xmlns="http://www.w3.org/2000/svg"
  viewBox="${minX - 10} ${minY - 10} ${maxX - minX + 20} ${maxY - minY + 20}">
  ${parts.join('')}</svg>`
```

![The two paths: the reference runs straight and the alternate dips through node 3](docs/example.png)

Reads go in the third argument, and the code above draws them the same way.
Their shapes have `type: 'read'`, so call
`curvePaths(layout.shapes.curves, 'read')` for their curves.

- `readColor(read)` colours a read by its strand, as every tube map reader does:
  forward reads from `FORWARD_READ_COLORS`, reds, and reverse reads from
  `REVERSE_READ_COLORS`, blues, as JBrowse's alignments track colours strands. A
  read takes the shade its `id` picks, so neighbouring reads differ. Before
  2.1.0 sequenceTubeMap painted forward blue, as vg's tube map does since 2023

- `flattenPath(d, steps)` turns any curve, corner or node outline into points,
  each Bézier split into `steps` straight pieces. Use it for renderers that fill
  polygons, such as matplotlib or R's grid.
- `readMismatches(layout)` places every read's substitutions, deletions and
  insertions. Each has the read's `id`, its `x` to `xEnd`, the `y` and `height`
  of the read's tube, and the substituted `seq`.
- `readMismatches` marks an insertion at the read's first or last base
  `softClip`, a mark that sequenceTubeMap hides by default.

## Topology and placement

`layoutTubeMap` runs two phases. The package exports each one, so a caller can
run one topology under several placements:

```ts
const topology = layoutTopology(nodes, tracks, reads, spec)
const all = placeTubeMap(topology)
const confident = placeTubeMap(topology, {
  reads: { filter: [{ field: 'mapping_quality', gte: 30 }] },
})
```

- `layoutTopology` merges, orders, orients and sizes the nodes under the visible
  tracks and every primary read, and fixes each node's x from placing them all
- `placeTubeMap` lays out the haplotypes and the reads its spec and host keep at
  the topology's x positions, so every placement of one topology lines up
- Read filters never move a node, so a node that only filtered-out reads visit
  keeps its place and is drawn empty
- `topologySpec(spec)` returns the parts of a spec `layoutTopology` reads, for a
  host to key a cache of topologies on

## Facets

`placeFacets` places one topology once per subset and stacks the panels, each
with an `offsetY`, at the topology's x:

```ts
const { panels, bounds } = placeFacets(topology, {
  facet: { field: 'sample_name' },
})
```

- `facet.field`: `read_group` or `sample_name` splits the reads and repeats
  every haplotype in each panel. `sample` splits the haplotypes by the sample in
  their PanSN names (`parsePanSN`), keeps the reference in every panel, and
  places the reads in a last panel
- A panel's `facet` is `{ field, key }`, or `{ field: 'sample', reads: true }`
  for the reads panel; `placeTubeMap(topology, spec, { panel })` places one
  panel alone
- Without `facet`, or with nothing to split, `panels` holds one panel of
  `placeTubeMap`'s layout

## The spec

Options are a grammar of graphics, spelled as bandage-core's
[graph grammar](https://github.com/GMOD/bandage-core/blob/main/agent-docs/graph-grammar.md)
spells them, so GraphGenomeViewer, BandageJS, haplotubemap and ggtubemap share
one set of words. Every part is optional; an unset part draws as below.

```ts
const spec: TubeMapSpec = {
  transform: [{ type: 'merge' }, { type: 'unstrand' }],
  nodes: { encoding: { width: { scale: { type: 'log' } } } },
  tubes: {
    stat: 'band',
    encoding: {
      strokeWidth: { field: 'frequency', scale: { type: 'linear' } },
    },
  },
  reads: {
    show: true,
    stat: 'identity',
    filter: [{ field: 'mapping_quality', gte: 20 }],
  },
  facet: { field: 'sample' },
}
```

- `transform`, the steps over the graph before layout, none by default:
  - `merge` joins each chain of nodes with no branch between
  - `unstrand` drops strand from every band, so (+A→+B) and (-B→-A) band
    together
  - A fold of short variants is graph-fold's, which a host runs on the graph
    before it reaches this layout, so it is no step here
- `nodes.encoding.width`, ggplot2's `width`, a node's length along the map:
  - `{}` or `{ scale: { type: 'log' } }` (default): log2 of the length, in
    characters, as bandage-core's grammar draws a tube map
  - `{ scale: { type: 'identity' } }`: a base per character, at the host's
    `charWidth`, so a label's letters sit over their bases, as sequenceTubeMap
    draws
  - `{ scale: { domain: [0, 100], range: [0, 1] } }`: linear, 100 bases to the
    px, less a character, and never below 0
  - `{ value: 84 }`: every node 84 px
- `tubes`, the haplotypes:
  - `stat: 'band'` bands every haplotype but the reference, one band per edge,
    and leaves the reference its own lane
  - `encoding.strokeWidth`: `{ value: 6 }` draws every tube 6 px; by
    `frequency`, a `log` scale (default) draws sequenceTubeMap's (ln f + 1) × 4
    px and `invalid` px (15) for a tube with no frequency, or for every tube
    when no frequency is above 1, vg's placeholders, and a `linear` scale draws
    `domain: [0, 1]` haplotypes to `range: [0, 15]` px, so widths compare as
    counts
- `reads`:
  - `show` (true)
  - `stat: 'band'` bands the reads, one band per edge; they stack under the
    haplotypes either way
  - `filter`: the predicates a read must meet, such as
    `{ field: 'mapping_quality', gte: 20 }`
- `facet.field`: one panel per value, as above

What a host measures or its user picks for the moment sits beside the spec:
`layoutTopology(nodes, tracks, reads, spec, { charWidth })`, the label font's
character width, and `placeTubeMap(topology, spec, { focusReadNames, panel })`,
the reads to show alone and one panel to place. `layoutTubeMap` takes both.

## Development

```sh
pnpm install
pnpm lint
pnpm format:check
pnpm typecheck
pnpm build
pnpm test --run
pnpm test:pack
```

- `test/layout.golden.test.ts` pins every shape and node position for the
  sequenceTubeMap demo examples and a few bundled graphs, under each option that
  picks a different layout path
- `scripts/dump-viewer-fixtures.ts` regenerates the inputs in `test/fixtures`
  from a viewer checkout
- After an intended layout change,
  `pnpm test --run -u test/layout.golden.test.ts` rewrites the goldens in
  `test/layout-golden`

`CHANGELOG.md` lists the changes in each version.

## Releasing

- `pnpm version <patch|minor|major>` runs the CI checks, bumps `version`, writes
  the changelog with git-cliff, tags `v<version>` and pushes the tag
- `.github/workflows/publish.yml` checks that the tag names the package version,
  tests, and publishes to npm with provenance
- A `release` job then creates a GitHub release with notes copied from
  `CHANGELOG.md`

## See also

- [jbrowse-plugin-graphgenomeviewer](https://github.com/GMOD/jbrowse-plugin-graphgenomeviewer) -
  JBrowse 2 plugin that browses these graphs by locus
- [haplotubemap](https://github.com/cmdcolin/haplotubemap) - our fork of the
  tube map app
- [ggtubemap](https://github.com/GMOD/ggtubemap) - tube maps as ggplot2 layers
- [@jbrowse/bandage-core](https://github.com/GMOD/bandage-core) - Bandage layout
  and drawing engine
- [@gmod/gbz-base](https://github.com/GMOD/gbz-base-js) - range-request reader
  for `.gbz.db` databases

Tutorials on [jbrowse.org](https://jbrowse.org/jb2/docs/tutorials/)

- [HPRC part 1: graph alleles and haplotypes](https://jbrowse.org/jb2/docs/tutorials/pangenome_hprc/)

## License

MIT

## Footnote

Derived from https://github.com/vgteam/sequenceTubeMap, keeping its original MIT
copyright notice.
[docs/differences-from-upstream.md](docs/differences-from-upstream.md) lists
what this package adds and changes.
