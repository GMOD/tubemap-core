# Differences from upstream sequenceTubeMap

- **Upstream:** `src/util/tubemap.js` in
  [vgteam/sequenceTubeMap](https://github.com/vgteam/sequenceTubeMap), whose
  `master` is still `33b7a7e` (2025-08-21), the commit our viewer fork branched
  from
- **Here:** the layout passes from that file, ported to TypeScript with no DOM
  or d3, and moved out of the viewer fork on 2026-09-26 (`8fc102b`)
- Hashes name commits in this repo; "viewer" marks one in
  [GMOD/pantubemap](https://github.com/GMOD/pantubemap) from before the move
- Add an entry when a change makes the layout draw differently from upstream,
  fixes something upstream still gets wrong, or adds API upstream lacks

The viewer's own differences (in-browser `.gbz.db` and GAM reading, the UI,
headless rendering) are in its
[docs/differences-from-upstream.md](https://github.com/GMOD/pantubemap/blob/main/docs/differences-from-upstream.md).

## New in the layout

### Coarsened bands

- The layout draws one band per node-to-node edge instead of one ribbon per
  read, so a view costs O(edges) rather than O(reads); bands go through the
  ordinary read placement (viewer `8ac3c01`)
- `ignoreStrand` merges +A→+B with −B→−A into one band (viewer `8ac3c01`)
- The layout bands haplotypes too, leaving the reference in its lane (`e62f4dc`)
- Banding counts each deduplicated walk `count` times, so 240 walks standing for
  464 haplotypes label as 464 (`b02c141`). A PanSN haplotype of several walks,
  as an assembly in contigs has, counts once, by the largest `count` among them,
  as graph-fold counts it. It used to count once a walk, so a band that every
  haplotype takes read as 67% where one of two came in two pieces
- The reference of banded haplotypes draws as one haplotype whatever its
  `count`: as wide as a tube with no count under a log width, the bands drawing
  its count, and one haplotype's width under a linear one. The haplotypes that
  share its walk draw as bands along it where every haplotype is placed. They
  used to widen the reference lane as well, and to band in every sample panel
  and reads panel, as 80% of a sample they were no part of
- Each haplotype band holds its share of the banded haplotypes, counting a walk
  once however often it crosses the edge (`d028e1e`, `364804b`)
- Before banding, the layout turns walks stored back to front to match the
  reference, so reverse bands mark real inversions; MICB-KIR3DL1 goes from 97
  bands to 72 (`b38cd57`)
- It turns them before ordering the nodes as well, so neither columns nor lanes
  depend on which way the graph stores a haplotype. Upstream orders each walk as
  stored: on MICB-KIR3DL1 ten haplotypes stored back to front drew stepping
  right to left, apart from the forward copies of the same two walks. A turned
  haplotype, the ruler included, has `isCompletelyReverse` flipped, so a host
  still reads its coordinates from its stored first step. A band panel keeps the
  orientation the whole view gives each haplotype
- A walk is turned around when the last node it shares with the reference comes
  before the first on the reference walk, not when it visits most of its nodes
  in reverse, so a haplotype that spends most of the window inside an inversion
  keeps its flanks forward; at an HPRC chr16 inversion breakpoint the commonest
  walk goes from 53 reverse bands to 5 (`7de7785`). That progress is measured
  between the nodes the reference visits once where the walk shares two, so the
  steps of an inversion, which run back along the reference, cannot turn a
  forward walk; otherwise each shared node counts at the reference's visit
  nearest the one before, following the copy of a repeat the walk is on
- A walk that visits the reference's nodes only one way keeps that direction, so
  a tandem copy that steps back past its start is not turned around. One that
  ends where it started on the reference reads the way it walks more bases, as
  `@gmod/gfa-tabix` reads a chain's departures
- A walk that shares no node with the reference, such as a contig inside an
  insertion, reads the way most haplotypes settled before it walk its nodes,
  counting each `count` times. Where none settles any, the walk with the most
  bases starts at its lower-numbered end and the others settle by it, so neither
  the order of the input nor the way each walk is stored decides

### Topology, placement and facets

- `layoutTopology` fixes node order and x once; `placeTubeMap` places any subset
  of tracks and reads at those x positions, so read filters never reorder or
  merge nodes (`62e91a6`, `a0be2fc`)
- `tubes.stat` and `reads.stat` band haplotypes and reads independently
  (`b1536a8`)
- `placeFacets` stacks one aligned panel per read group, read sample or PanSN
  haplotype sample (`084bc96`, `3fa63a5`), or per walk the spec's `walks` lifts
- Band ids run on from one panel of a stack to the next, so one id names one
  band, but for the haplotype bands of panels that hold every haplotype, which
  are the same bands under the same ids. A walk facet's reads panel used to
  start its haplotype bands again from the first id
- A panel's `readCount` is the reads placed in it, faceted or not; unfaceted, it
  was the count of bands wherever a part drew bands
- A panel's `haplotypeCount` is what its bands' shares are of. The whole view's
  left out each walk's `count` and the haplotypes identical to the reference,
  and a sample panel's shares counted those of other samples that share its
  walks: 99% to 1% where a sample's two haplotypes part, one on a common walk. A
  band is still as wide there as in the whole view
- A panel draws each tube as wide as the unfaceted view does: whether the counts
  are vg's placeholders is judged over every haplotype of the topology, not over
  the panel's
- A panel or a read filter draws each band as wide as the whole view does: a
  band's width is scaled to the busiest edge among the topology's every track
  and read, not to the busiest edge of the subset placed, which drew 4 reads in
  one panel as wide as 9 in the next

### Options

- Options are one spec in bandage-core's graph grammar (`TubeMapSpec`), where
  upstream had flat settings: `nodeWidthOption` is `nodes.encoding.width`,
  `mergeNodes` and `ignoreStrand` are the `merge` and `unstrand` steps of
  `transform`, the coarsened view is a part's `stat: 'band'`, and the read
  filters are `reads.filter`. Unlike upstream, nothing merges unless the spec
  says `merge`, and nodes are drawn at a log width unless it states `identity`,
  a base per character
- `tubes.encoding.strokeWidth` sets the tube width (`c78fcb8`), and by `count`
  under a linear scale makes a walk standing for n haplotypes n tubes wide
  (`518f125`)
- `reads.filter` takes Vega-Lite's field predicates: one or more of `gte`, `gt`,
  `lte` and `lt` on `mapping_quality` or `score`, and `equal` or `oneOf` on
  `read_group`, `sample_name`, `name` or `is_reverse`. It took `mapping_quality`
  at or above a cutoff alone, as upstream's mapping quality cutoff does
- A spec may carry `$schema`, which points an editor at a JSON Schema for it and
  which the layout does not read
- The haplotypes a track stands for are its `count`, and a tube width reads them
  by `field: 'count'`, as bandage-core's grammar spells both, a field being the
  column of that name. They were `freq` and `frequency` through 5.x. A tube
  width by `frequency` is refused, and a track or read that still states `freq`
  throws naming the track, so neither draws at a default width
- A linear `nodes.encoding.width` scale sets the bases to a px, where upstream's
  `small` width fixes 100 bases a character (`b84047c`). With neither end
  stated, `{ scale: { type: 'linear' } }` as bandage-core spells it, it is 100
  bases a character, where it drew at the log width
- The layout checks the spec and the host options, and throws one error listing
  each key or value they do not have at its path, as
  `tubes.stat takes one of "identity", "band", not "bands"`. A misspelt key used
  to draw as its default, a read filter on an unknown field or with an operator
  it did not have placed no read, and a `value` of `"6"`, a `range` of `[6]` or
  a `domain` of `[0, 0]` gave bounds of NaN. `readTubeMapSpec` and
  `tubeMapSpecOf` read a spec for a host, and `readTubeMapHost` and
  `tubeMapHostOf` the host options
- A node may omit `seq`, as the nodes of a graph fetched with `removeSequences`
  do (`2a43357`)

### Output any renderer can draw

- `linkTracks` makes tubes from a graph's links, so a graph that states no
  walks, such as gfa-to-tabix's coarse tier, draws as a tube map
  ([large regions](coarse-tier.md)). Upstream draws only what a walk or read
  visits
- The layout uses no DOM, and sizes each node's label by multiplying one
  character width where upstream measured an SVG `<text>` element (viewer
  `166b9b4`)
- The layout gives each shape its track's id and no color, so recoloring needs
  no new layout (`6972630`)
- `curvePaths`, `nodeOutlinePath`, `flattenPath` and `readMismatches` turn the
  layout into path data, polygons and placed read edits (`ba4f215`)
- A rectangle its track travels right to left carries `reverse: true`, taken
  from the path segment and not from the rectangle's ends, which a read's
  offsets can put either way round
- `bounds` covers everything drawn, including track ends and turnarounds out to
  their outer corners (`617a54d`); upstream keeps no left edge, and takes its
  right edge from node positions alone, which misses turnarounds past the last
  column

## Layout that draws differently

- Tubes are ordered by where they go as well as where they come from. Upstream
  starts tubes in input order and orders each column by the one to its left, so
  haplotypes given in no order cross in a tangle at the first bubble: 2,210
  crossings among the 91 walks from MICB to KIR3DL1, which draw with 32. The
  columns are swept from the right and the left in turn while tubes cross less
  for it, a wide tube counting for more and a tube turning across another for
  half. Tubes that turn around together are ordered so that their turns ring
  each other. The reference is ordered as any other haplotype is, so it can
  start below others, where upstream starts the first track on top
- Each node, and each tube passing in a gap, keeps the height its own tubes had
  in the column before, where it has room. Upstream moves a whole column by one
  shift, so a tube passing a tall bubble steps with every column of it. Of
  shifts that cost the same, the one that keeps the reference straight is taken
- A read or band that passes columns without a node passes them all at one
  height, inside any longer one of its source over it. Upstream puts it under
  the nodes of each column in turn, so a long deletion steps up and down with
  every column it skips
- Where the reference is the only haplotype drawn, as in banded views and the
  coarse tier, a band or link that only skips along it is drawn over it, the
  shortest innermost. Upstream hangs every read under the haplotypes, where a
  long deletion dips below the tallest stack of alleles it passes and crosses
  what leads to them
- A tube is as wide all the way round a turn as along its rows, where upstream
  draws every stem 7 px or less, so a 60 px band ran through a 7 px neck. Turns
  that ring each other bend about one centre, where upstream gives every bend a
  7 px radius and a stack of them meets in a mitre. A turn is one path in
  `shapes.turns`, in place of upstream's two corners and three rectangles
- A turn takes the place nearest its column that is outside the turns within its
  rows, and shares it with turns at other rows. Upstream gives each the next 10
  px out in the order they are drawn, so inner turns cross outer ones. Lane
  changes end short of the turns beside a column, where upstream runs one over
  the other. Crossings at the turns of an HPRC chr14 inversion go from 3,905 to
  1,803
- A node's box is drawn 5 px outside its tubes (`NODE_PAD`), nodes of a column
  lie 14 px apart and columns 28 px, where upstream has 9, 25 and 40. A gap
  where a wide tube changes lanes takes up to upstream's 40 px, so curves draw
  no thinner. An HPRC NEGR1 window goes from 1,833 to 1,205 px tall
- Where nodes are a base per character the box stays 9 px outside its tubes, as
  upstream's does, since hosts write the bases across its top, and nodes and
  columns lie 8 px further apart than above. Each node says which it has as
  `pad`
- A haplotype runs 12 px past the node it ends in, or 16 where nodes are a base
  per character, where upstream runs 20, so one that ends and one that starts
  across the least gap do not touch
- Column gaps grow with the square root of a lane change's rise past 35 px, so
  one long jump no longer sets its whole column's width. The viewer draws
  hprc-chrM 29% narrower as a result (`8be2cec`)
- A steep curve keeps its tube width, because its outer edge turns late and its
  inner edge early; upstream drew a hairline (`93a9b84`)
- `curvePaths({ gapWidth })` judges steepness at the width of a gap in a
  squeezed drawing, and gives the reference curves in a group the spread they
  need before the other curves (`a28d63d`)
- A read that ends in a node and one that starts in it share a row when one base
  or more lies between them, where upstream wants two, so the bands either side
  of a 1 bp node share a row (viewer `8ac3c01`)

## Upstream bugs fixed here

### Strand and orientation

- The pass that straightens the reference reverse-complements each node it
  turns, keeping lower case and IUPAC codes; upstream only reverses the sequence
  (`378eaf4`)
- Reads stored on the reverse strand are turned around before the nodes are
  ordered, so a read orders them the same way whichever strand it is stored on.
  Upstream turns them after, unless it merges nodes, so one through an insertion
  could draw as a loop. A read that crosses an inversion can still order them by
  how it is stored
- The straightening pass turns reads around with the nodes it turns; upstream
  leaves their reverse visits in place, which produce a double turnaround
  (`497c2d5`)
- A multi-base substitution on a reverse read draws reverse-complemented.
  Upstream reverses its reverse complement, which yields a plain complement
  (vgteam/sequenceTubeMap#71, `a90c91f`)
- A reverse visit's mismatches count from the node's right end (`003693c`), and
  reversing a read flips mismatch positions around `sequenceLength`, not the
  node's pixel `width` (viewer `72f9e82`)
- Merging folds a read's reverse visits along their strand (`2c819b7`)
- Nodes merge again once the orientation vote has turned them, so a chain that
  the graph states on both strands is one box: an HPRC chr16 inversion goes from
  55 columns to 8. Upstream merges only before the vote. Each node lists the
  input nodes it draws as `members`
- A node the straightening pass turns is marked `switched`, as a node the
  orientation vote turns is, so `switched` says of any node that its `seq` is
  the reverse complement of the input's. Upstream marks only the second

### Ordering and placement

- Gap curves group by the order slots they span; upstream lumps every gap-to-gap
  curve into one `"null,null"` group and sorts groups on `NaN` (`9357919`)
- The unreachable-node sentinel pass and the order copy-back run here.
  Upstream's `new Array(n)` is all holes, which `forEach` skips, so neither ran
  (viewer `72f9e82`)
- A node whose order is raised to clear a new stretch of a track raises the
  predecessors to its right as well as the successors, as upstream's comment
  says. Upstream's test for a predecessor reads `order` off a node index, which
  is never true, so none moves; raising them reorders 53 nodes of the bundled
  LPA repeat unmerged, and 3 of 1,500 random graphs
- Read comparators are symmetric (viewer `72f9e82`) and order nodeless segments
  transitively (`8cccccd`)
- A read segment at y 0 counts as placed (`9724ea3`)
- Read placement skips nodes without an order, so unreached nodes no longer get
  `contentHeight` NaN (`09b6b73`)
- The nodes of one order slot that no haplotype visits stack one under the next.
  Upstream gives them all one y, so two alleles that only reads visit draw over
  each other, as did the nodes off the reference under banded haplotypes, 58
  pairs in 9 of the 15 bundled graphs, and the empty nodes of a sample panel
- Reads share a row of a node by the bases each covers along the node's forward
  strand, so a read that enters a node by its right end holds that end of the
  row. Upstream counts every read's last base from the node's left and every
  first base to its right, which drew a read that crosses an inversion
  breakpoint over the read starting under it, and one band over another where
  both met the same edge of a node
- A read is kept when any chain of reads connects it to a node a haplotype
  visits, in whatever order the reads come. Upstream drops a read none of whose
  nodes is ordered when its turn comes, so a read on nodes that only a later
  read reaches was left out, and its nodes with it
- A lane change right to left widens the gap it crosses. Upstream widens the gap
  left of the column it lands in, which left a tall step back as little as 40
  px: 17 of 105 such steps in the bundled graphs were cramped, by up to 80 px
- A read leaves a node from its first base when that lies past where tracks
  leave the node, and arrives at its last base when that lies short of where
  they enter. A node's bases run 4 px past those points each side, so upstream
  drew such a read back over the base before it: under a linear width, where a
  short node is 0 px wide, it covered the read ending there. The curves of one
  gap turn between the innermost of their ends and run straight to their own, so
  they stay one lane apart. Bands leave and enter nodes where tubes do, with no
  stub drawn back into either node

### Crashes and bad values

- `small` gave nodes under 94 bp a width of −8, `compressed` gave an empty node
  −Infinity, and a `count` of 0 gave a tube −Infinity; widths now stop at 0
  (`f770b10`)
- A track typed `read` among the haplotypes is laid out with the reads. Upstream
  splices the wrong read and crashes lane assignment (`0e0eed4`), and through
  9.1.0 one crashed here where nodes merged
- A node that states an `x` or a `y` of its own, as one from an earlier layout
  does, is placed as any other is. It gave bounds of NaN
- A tube of a fractional width runs straight where it keeps its height. Its
  height was compared exactly, so rounding broke it into flat curves, more than
  half the curves of a map at 2.3 px a tube
- A track passed among the reads is a read whatever its `type`. One with no
  `type` drew as a haplotype, from 20 px before its first node to 20 px past its
  last whatever its offsets, and `readMismatches` placed none of its edits
- `readMismatches` marks a soft clip by the visit an insertion is on. It went by
  the entry's place in `sequenceNew`, so where visits with no edit were left out
  it marked insertions inside a read
- `readMismatches` reads an unset `firstNodeOffset` or `finalNodeCoverLength` as
  0 when it marks a soft clip, as the layout does when it places the read
- `mergeNodes` accepts a read without `sequenceNew` (`e0131a2`), and one whose
  `sequenceNew` lists only some of its visits, each entry going to the next
  visit of its node as `readMismatches` places it. Upstream reads the entries by
  position and fails on the first visit past them
- The layout throws naming the track and the unknown node it visits; upstream
  fails later on `undefined` (`2f36cb8`)
- The layout throws naming the track or node whose `count`, `sequenceLength`,
  `firstNodeOffset`, `finalNodeCoverLength` or mismatch `pos` or `length` is not
  a number of 0 or more. A `count` of NaN gave bounds of NaN, and one of `"3"`
  was read as 3
- The layout throws where two nodes share a name or two tracks or reads an id.
  The later node answered to the name, so a walk took its length and bases for
  the other's, and a shape's id did not say which track it was of
- A haplotype that steps on no node is left out, as a read that steps on none
  already was

## Speed

| Change                                                                                 | Commit                                     |
| -------------------------------------------------------------------------------------- | ------------------------------------------ |
| `Set` lookups replace `indexOf` scans in five passes                                   | viewer `dcd8ad0`                           |
| `placeReads` finds neighbouring segments in O(L), not O(L²)                            | viewer `8a6fc79`                           |
| `isSuccessor` reuses one stamped `Int32Array`                                          | viewer `e75ead5`                           |
| `placeReads` builds each read source's set once per layout: 150 kb MHC 11–22 s → 5–6 s | `ee9a8d3`                                  |
| `mergeNodes` compacts in one pass: 160,000-node chain 3.3 s → 1.0 s                    | `425d2bb`                                  |
| Straightening scans the reference once: reverse 40,000 visits 3.8 s → 0.19 s           | `c495959`                                  |
| Typed arrays, numeric keys and resolved names in the hot passes                        | `7e42d89`, `8039061`, `29a8b36`, `448fc77` |

## Inherited and still open

- `compareTrackByInitialOrdering` returns 0 for two tracks that never meet, so
  the draw-order sort has no consistent total order
- Reads stack inside nodes, so loading reads moves the haplotype nodes below
  them: 10 of 63 on hprc-chrM
- Node orientation votes count reads as well as haplotypes
