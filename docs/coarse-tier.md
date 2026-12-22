# Large regions: a graph with links and no walks

A tube map of haplotypes draws every walk through a region, which stops being
readable, or loadable, past a few hundred kb. For wider views
[gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix/blob/main/docs/subcommands.md#fold-the-coarse-tier-with-small-variants-folded-into-the-reference)
folds every variant under a size into the reference and writes what is left as a
coarse tier. The tier states the graph's nodes and links and no walks, so
`linkTracks` makes the tubes from the links.

![8 Mb of GRCh38 chr17 around MAPT, from the human coarse tier: the reference is a straight line and the changes of 10 kb or more are tubes, a deletion as a lane over what it skips and an insertion under the line through a node of its own](coarse-tier.png)

```ts
import { GfaTabixFile } from '@gmod/gfa-tabix'
import { TabixIndexedFile } from '@gmod/tabix'
import { layoutTubeMap, linkTracks } from '@jbrowse/tubemap-core'
import { RemoteFile } from 'generic-filehandle2'

const url =
  'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38.joined.fold10000.graph.bed.gz'
const file = new GfaTabixFile({
  graph: new TabixIndexedFile({
    filehandle: new RemoteFile(url),
    tbiFilehandle: new RemoteFile(`${url}.tbi`),
  }),
})
const chr17 = 'GRCh38#0#chr17'
const gfa = await file.getGraphForRange(chr17, 45_000_000, 47_500_000)

const lines = gfa.split('\n').map(line => line.split('\t'))
const nodes = lines
  .filter(([type]) => type === 'S')
  .map(([, name, , ...tags]) => {
    const tag = Object.fromEntries(tags.map(t => [t.slice(0, 2), t.slice(5)]))
    return {
      name,
      sequenceLength: Number(tag.LN),
      onReference: tag.SN === chr17 && tag.SR === '0',
      start: Number(tag.SO),
    }
  })
const links = lines
  .filter(([type]) => type === 'L')
  .map(([, from, fromStrand, to, toStrand]) => ({
    source: `${fromStrand === '-' ? '-' : ''}${from}`,
    target: `${toStrand === '-' ? '-' : ''}${to}`,
  }))
const reference = {
  id: 0,
  name: chr17,
  sourceTrackID: 0,
  sequence: nodes
    .filter(node => node.onReference)
    .sort((a, b) => a.start - b.start)
    .map(node => node.name),
}

const layout = layoutTubeMap(
  nodes,
  [reference],
  linkTracks(nodes, links, reference),
  { transform: [{ type: 'merge' }] },
)
```

- `linkTracks` returns tracks to pass as the reads. Each is `type: 'read'`, so
  draw its curves with `curvePaths(curves, 'read')`, and its `name` is its walk
  as a GFA W line writes one, `>s1>s5>s4`
- Its tubes take the ids after the reference's. Pass `{ firstId }` as a fourth
  argument where other tracks have those
- Every link the reference does not take is drawn once. A tube follows links
  until it is back on the reference, so an allele that does not branch is one
  tube, from the edge of one reference node to the edge of another
- Where alleles branch, a tube goes the first way the links state and another
  draws what is left, from the edge of the node they part at. **A tube is not a
  haplotype**: the tier does not say who carries what
- A tube that only skips reference passes over it, and one with nodes of its own
  under it. Either passes the columns it skips in one lane, inside any longer
  skip
- An inversion is two links, into the far end of the stretch and out of the near
  one, and draws as two tubes that turn around at its ends
- A node that neither the reference nor a chain of links from it reaches is left
  out, as a read that connects to nothing is
- For a whole chromosome, fold at a larger size: the human tier above, folded
  again with `gfa-to-tabix fold --below 100000`, has 251 nodes on chr1, 118 of
  them on the reference
- `scripts/coarse-tier-demo.ts` draws six regions this way in one HTML page,
  each wrapped into rows, from the graphs in `test/fixtures/coarse-tier`, which
  `scripts/coarse-tier-fixtures.ts` fetches
