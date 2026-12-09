# From 5.0.0 to 6.0.0

6.0.0 takes bandage-core's word for the haplotypes a track stands for, checks
what it is given, and widens what a read filter can say. It also carries the
layout fixes of 5.0.1 and 6.0.0, which move some drawings.

## What a caller changes

- A track's `freq` is `count`. Rename the key on the tracks going in and read
  the new one on the tracks coming out. A track or read that still states `freq`
  is refused with an error naming it, where it would have drawn at a default
  width
- A tube width by `field: 'frequency'` is by `field: 'count'`. The scales and
  the defaults are as they were
- The layout checks the spec and the host options, and throws one error listing
  every key or value they do not have, at its path. A misspelt key used to draw
  as its default. `readTubeMapSpec` returns the problems as a list for a host
  that reads a spec from a user
- `null` is refused where a part or a value is expected, where it read as unset.
  Leave the key out. `focusReadNames` and a panel's `key` still take `null`
- A `fold` step and `tubes.stat: 'route'` are refused, each with where
  bandage-core's word goes: a host folds and bundles the graph before the layout
- `ReadPredicate` is a union. Code that read `predicate.gte` narrows first, as
  `'gte' in predicate`. A filter written for 5.x still reads
- `LinearScale` is `{ type: 'linear', domain?, range? }`. The shape it had, both
  ends stated and the type optional, is `LinearEnds`

A 5.x spec that stated a tube width and a read filter reads in 6.0.0 as:

```json
{
  "tubes": { "encoding": { "strokeWidth": { "field": "count" } } },
  "reads": { "filter": [{ "field": "mapping_quality", "gte": 20 }] }
}
```

## What is new

- `reads.filter` takes Vega-Lite's field predicates: `gte`, `gt`, `lte` and `lt`
  on `mapping_quality` or `score`, and `equal` or `oneOf` on `read_group`,
  `sample_name`, `name` or `is_reverse`
- A linear `nodes.encoding.width` may leave out its ends, and is then 100 bases
  a character
- A spec may carry `$schema`
- [The tube-map dialect](spec.md#the-tube-map-dialect) lists which words this
  spec shares with bandage-core's graph grammar

## What draws differently

No option brings the old drawings back; each is a fix.

### Nodes

- The nodes of one column that no haplotype visits stack one under the next,
  where they took one y and drew over each other
- A linear node width with no `domain` draws 100 bases a character, where it
  drew at the log width
- A node the layout turns keeps the case and the IUPAC codes of its sequence,
  and is marked `switched` whichever pass turned it
- A node's outline reaches the node's extent under a `value` width narrower than
  a character

### Tubes and bands

- A band is as wide in a facet panel or under a read filter as in the whole
  view, where it was scaled to the busiest edge of the subset placed
- A panel draws each tube as wide as the unfaceted view does
- The reference of banded haplotypes draws as one haplotype whatever its
  `count`, and the haplotypes that share its walk draw as bands along it only
  where every haplotype is placed
- A lane change from right to left widens the gap it crosses, where a tall step
  back was left as little as 40 px
- Band labels group digits as en-US whatever the machine's locale

### Reads

- Reads share a row of a node by the bases each covers along the node's forward
  strand, so a read on a reverse visit no longer draws over the read beside it
- A track passed among the reads is a read whatever its `type`
- A read is kept whenever a chain of reads connects it to a node a haplotype
  visits, in whatever order the reads come
- Merging nodes takes a read whose `sequenceNew` lists only some of its visits
- `readMismatches` reads an unset `firstNodeOffset` or `finalNodeCoverLength` as
  0 when it marks a soft clip

### Panels, bounds and the ruler

- The one panel of an unfaceted `placeFacets` counts the reads placed in it,
  where it counted the bands that draw them
- A walk facet's reads panel numbers its haplotype bands as the panels above it
  do, where it started again from the first id
- `bounds` reaches the outer corner of a turnaround, where one at the last
  column stood 1 px past `maxX`
- An unnamed haplotype is not taken for the ruler's track when no track carries
  a ruler
- A haplotype that steps on no node is left out, where the layout failed

[Differences from upstream](differences-from-upstream.md) describes each of
these beside the upstream behavior it replaces.
