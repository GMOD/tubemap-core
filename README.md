# @jbrowse/tubemap-core

sequenceTubeMap's layout: graph nodes and paths (and reads) in, tube map shapes
out, with no DOM, d3 or React. Its options are a grammar of graphics in the
words of bandage-core's
[graph grammar](https://github.com/GMOD/bandage-core/blob/main/agent-docs/graph-grammar.md),
which GraphGenomeViewer, BandageJS, haplotubemap and ggtubemap share.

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
- Every part of the spec is optional; an unset part draws as its default

## Docs

- [The layout](docs/layout.md): what `layoutTubeMap` returns, drawing it,
  topology and placement, and facets
- [The spec, the host options and the inputs](docs/spec.md): every key, with
  what it takes, its default and what it does
- [Differences from upstream](docs/differences-from-upstream.md): what this
  package adds to and changes from sequenceTubeMap
- [DEVELOPING.md](DEVELOPING.md): the checks, the golden tests and releasing

## See also

- [jbrowse-plugin-graphgenomeviewer](https://github.com/GMOD/jbrowse-plugin-graphgenomeviewer):
  JBrowse 2 plugin that browses these graphs by locus
- [haplotubemap](https://github.com/cmdcolin/haplotubemap): our fork of the tube
  map app
- [ggtubemap](https://github.com/GMOD/ggtubemap): tube maps as ggplot2 layers
- [@jbrowse/bandage-core](https://github.com/GMOD/bandage-core): Bandage layout
  and drawing engine
- [@gmod/gbz-base](https://github.com/GMOD/gbz-base-js): range-request reader
  for `.gbz.db` databases
- [Pangenome tutorials on jbrowse.org](https://jbrowse.org/jb2/docs/tutorials/#pangenomes)

## License

MIT

Derived from https://github.com/vgteam/sequenceTubeMap, keeping its original MIT
copyright notice.
