# Crowded maps: fold the small variants first

A window of a few tens of kb in a graph of hundreds of haplotypes has thousands
of nodes, most of them for variants of a few bases. The layout gives each node
room, so the map is hundreds of thousands of px wide, and a large variant in it
is too spread out to see.
[@jbrowse/graph-fold](https://github.com/GMOD/graph-fold) takes the nodes and
tracks of `layoutTubeMap`, merges every variant under a size into the reference,
and returns nodes and tracks to lay out in their place.

![19 kb of chr14 in 464 haplotypes. Before folding, a stretch of the map is a block of fine lines. Folded at 1 kb, it is 14 tubes through 22 nodes, and the haplotypes with a 7.4 kb inversion loop back through the block in the middle. Banded, the same graph has one band for each edge](crowded-maps.png)

```ts
import { WalkFile } from '@gmod/gfa-tabix'
import { foldGraph } from '@jbrowse/graph-fold'
import { layoutTubeMap } from '@jbrowse/tubemap-core'

const file = new WalkFile({
  walksUrl:
    'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38.walks.gz',
})
const { tables } = await file.getGraphForRange('chr14', 34_543_000, 34_562_000)
const { nodes, walks } = tables

const fold = foldGraph(
  Array.from(nodes.names, (name, i) => ({
    name,
    sequenceLength: nodes.lengths[i],
  })),
  walks.names.map((name, w) => ({
    id: w,
    name,
    sourceTrackID: 0,
    sequence: Array.from(
      walks.steps.subarray(walks.offsets[w], walks.offsets[w + 1]),
      (node, k) =>
        `${walks.reversed[walks.offsets[w] + k] ? '-' : ''}${nodes.names[node]}`,
    ),
  })),
  { threshold: 1000, cluster: true, referenceRevisits: tables.revisited },
)

const layout = layoutTubeMap(fold.nodes, fold.tracks, [], {
  nodes: { encoding: { width: { scale: { type: 'log' } } } },
  tubes: { encoding: { strokeWidth: { scale: { type: 'log' } } } },
})
```

- `threshold` is the size in bp from which a variant is drawn. State it beside
  the picture, because another threshold draws other variants
- `cluster` draws the alleles of one site that have sequence of their own as one
  node, whatever their lengths
- A folded track stands for every haplotype that takes the same steps, and its
  `count` is how many. With a `log` tube width, a tube is wider the more
  haplotypes it has
- `fold.branches` lists each variant that is left, with its size and how many
  haplotypes have it. `fold.folded` is false, and `fold.reason` says why, for a
  graph that cannot be folded, such as one whose reference passes a node twice

## Bands

With `tubes: { stat: 'band' }` the layout draws one band for each edge, wider
the more haplotypes are on it, as a Sankey diagram does. Bands suit a graph with
many combinations of alleles. A band does not say which allele at one site goes
with which at the next, so use tubes where that matters.

Fold before banding. Bands on the chr14 graph as it comes cross far less than
its tubes, but that map is still 177,000 px wide.

## Loci with many copies

Some loci have too many distinct walks after folding. In 250 kb around the
amylase genes, haplotypes pass the same reference up to eight times and in both
directions, and 102 distinct walks, the reference among them, are left at a
threshold of 5 kb. `mostCommonTracks` keeps the reference and the walks that the
most haplotypes take:

```ts
import { mostCommonTracks } from '@jbrowse/graph-fold'

const { nodes, tracks, label } = mostCommonTracks(fold, inputTracks, 8)
const layout = layoutTubeMap(nodes, tracks, [], spec)
```

`inputTracks` are the tracks that `foldGraph` was given. Print `label` with the
picture, since it says how many haplotypes and variants are left out. ggtubemap
draws this locus in its
[walk files article](https://gmod.org/ggtubemap/articles/walk-files.html).

## Folding and the coarse tier

[The coarse tier](coarse-tier.md) is folded too, by `gfa-to-tabix fold`, once
for a whole genome. It states nodes and links and no walks, so its tubes are not
haplotypes. Use it for a chromosome or many Mb, and fold a window of walks where
the picture should show how many haplotypes have a variant.
