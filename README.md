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

## The spec

Options are a grammar of graphics, spelled as bandage-core's
[graph grammar](https://github.com/GMOD/bandage-core/blob/main/agent-docs/graph-grammar.md)
spells them, so GraphGenomeViewer, BandageJS, haplotubemap and ggtubemap share
one set of words. Every part is optional; an unset part draws as its default.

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

[docs/spec.md](docs/spec.md) is the schema reference: every key of the spec, the
host options and the input nodes and tracks, with what each takes, its default
and what it does. `pnpm autogen` generates its tables from `src/specKeys.ts`,
which the package exports, so a host can show the same descriptions.

What a host measures or its user picks for the moment sits beside the spec:
`layoutTopology(nodes, tracks, reads, spec, { charWidth })`, the label font's
character width, and `placeTubeMap(topology, spec, { focusReadNames, panel })`,
the reads to show alone and one panel to place. `layoutTubeMap` takes both.

## Docs

- [The layout](docs/layout.md): what `layoutTubeMap` returns, drawing it,
  topology and placement, and facets
- [The spec, the host options and the inputs](docs/spec.md): every key, with
  what it takes, its default and what it does, generated from `src/specKeys.ts`
- [Differences from upstream](docs/differences-from-upstream.md): what this
  package adds to and changes from sequenceTubeMap

[DEVELOPING.md](DEVELOPING.md) covers the checks, the golden tests and
releasing.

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
