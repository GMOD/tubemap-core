# @jbrowse/tubemap-core

sequenceTubeMap's layout: graph nodes and paths (and reads) in, tube map shapes
out, with no DOM, d3 or React. Its options are a grammar of graphics in the
words of bandage-core's
[graph grammar](https://github.com/GMOD/bandage-core/blob/main/agent-docs/graph-grammar.md),
which GraphGenomeViewer, panbandage, pantubemap and ggtubemap share.

```sh
pnpm add @jbrowse/tubemap-core
```

Versions 0.1.0 and 0.2.0 also went out as `@gmod/tubemap-core`, which is
deprecated; install this name instead.

## A region of a walk file

The layout's input is a region of a pangenome graph: the nodes over a range of
the reference and each haplotype's walk through them.
[gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix) writes walk files from a
GFA, with `--walks`, for a static web host to serve, and
[@gmod/gfa-tabix](https://github.com/GMOD/gfa-tabix-js) reads a region of one by
URL, in node and the browser.

```ts
import { WalkFile } from '@gmod/gfa-tabix'
import { layoutTubeMap } from '@jbrowse/tubemap-core'

const file = new WalkFile({
  walksUrl:
    'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38.walks.gz',
})
const { tables } = await file.getGraphForRange('chr6', 31_500_699, 31_500_949, {
  haplotypes: ['HG00097', 'HG00133'],
})
const { nodes, walks } = tables

const layout = layoutTubeMap(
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
)
```

- The walk file is the HPRC release 2.1 graph on GRCh38, which jbrowse.org hosts
- The range is 0-based and half-open, as in BED
- `tables` lists the reference's walk first, and track 0 is the reference
- A walk's steps are its track's `sequence`, with `-name` for a reversed step
- [pantubemap](https://github.com/GMOD/pantubemap) reads walk files this way,
  and merges walks that take the same steps into one track with a `count`

## Nodes and tracks by hand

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
- Every part of the spec is optional; an unset part draws as its default
- The layout throws on a key or value the spec does not have, naming its path;
  `readTubeMapSpec` returns the problems as a list

## Docs

- [The layout](docs/layout.md): what `layoutTubeMap` returns, drawing it,
  topology and placement, and facets
- [The spec, the host options and the inputs](docs/spec.md): every key, with
  what it takes, its default and what it does
- [Crowded maps](docs/crowded-maps.md): folding small variants into the
  reference with graph-fold, so that large ones show among hundreds of
  haplotypes
- [Large regions](docs/coarse-tier.md): drawing gfa-to-tabix's coarse tier, or
  any graph with links and no walks, with `linkTracks`
- [Differences from upstream](docs/differences-from-upstream.md): what this
  package adds to and changes from sequenceTubeMap
- [Upgrading to 6.0](docs/upgrading-to-6.0.md): what a caller of 5.x changes,
  and what draws differently
- [DEVELOPING.md](DEVELOPING.md): the checks, the golden tests and releasing

## See also

- [gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix): indexes a GFA by genome
  coordinate and writes the walk files
- [@gmod/gfa-tabix](https://github.com/GMOD/gfa-tabix-js): reads a region of
  gfa-to-tabix's files by range request
- [jbrowse-plugin-graphgenomeviewer](https://github.com/GMOD/jbrowse-plugin-graphgenomeviewer):
  JBrowse 2 plugin that browses these graphs by locus
- [pantubemap](https://github.com/GMOD/pantubemap): our fork of the tube map app
- [ggtubemap](https://github.com/GMOD/ggtubemap): tube maps as ggplot2 layers
- [@jbrowse/bandage-core](https://github.com/GMOD/bandage-core): Bandage layout
  and drawing engine
- [Pangenome tutorials on jbrowse.org](https://jbrowse.org/jb2/docs/tutorials/#pangenomes)
- [@gmod/gbz-base](https://github.com/GMOD/gbz-base-js): range-request reader
  for `.gbz.db` databases

## License

MIT

Derived from https://github.com/vgteam/sequenceTubeMap, keeping its original MIT
copyright notice.
