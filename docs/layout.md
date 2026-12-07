# The layout

What `layoutTubeMap` returns, how to draw it, and the two steps it is made of.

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

![The two paths: the reference runs straight and the alternate dips through node 3](example.png)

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
  places the reads in a last panel. `walk` gives each walk `spec.walks` lifts a
  panel of every haplotype, in the order `walks` names them, and places the
  reads in a last panel, once two or more are lifted; fewer leave one panel, as
  bandage-core's figure does
- A panel's `facet` is `{ field, key }`, or `{ field, reads: true }` for the
  reads panel of a `sample` or `walk` facet;
  `placeTubeMap(topology, spec, { panel })` places one panel alone
- A `walk` panel's `key` is the walk its host draws lifted over the rest.
  `liftedWalkNames(names, walkNames)` resolves `walks[].name` as bandage-core's
  resolver does, so every host lifts by one rule: a name lifts the walk it or
  one of its pieces names (`walkOrigin` cuts odgi's `:start-end`, vg's
  `[start-end]` and a fourth PanSN field), or the one walk whose name it begins
  up to a `#`. It returns the lifted `walks`, the names of their pieces as
  `lifted`, and the names that lift nothing as `unmatched`. `facetWalks`
  resolves against the topology's tracks, the haplotypes the host laid out, and
  a host's notice of unmatched names should resolve against the same
- Without `facet`, or with nothing to split, `panels` holds one panel of
  `placeTubeMap`'s layout
