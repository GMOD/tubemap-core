## [10.1.0](https://github.com/GMOD/tubemap-core/compare/v10.0.0...v10.1.0) (2027-01-01)

### Bug Fixes

- A haplotype turns around only where the graph makes it. Columns were given one haplotype at a time and never looked at again, so one could double back to a node that fits further on: LPA's short tandem repeat, which has no cycle, drew a loop or not by the order its haplotypes came in. Each step between two nodes on one strand now reads left to right unless that closes a cycle, and nodes off the reference face the way that turns haplotypes least. Over 500 random graphs with inversions tubes turn 57% less and maps are 27% shorter. Of 26 HPRC loci folded with graph-fold, five draw with fewer turns, from 553 to 71 at the defensins, and none with more; SMN turns 19% less and draws 14% taller. The bundled haplotype maps but LPA's are as they were ([765ce3d](https://github.com/GMOD/tubemap-core/commit/765ce3d74522897db61f28311d6e3b841714b517))

### Documentation

- Docs/crowded-maps.md shows graph-fold with the layout: a chr14 inversion among 464 haplotypes before folding, folded and banded, and what to do where folding leaves too many walks ([ce7c13d](https://github.com/GMOD/tubemap-core/commit/ce7c13dad046d5cb5e0d88723f2db5fc67fccd65))

### Features

- A haplotype passes the small variants inside a large one it skips at one height, where it stepped up and down with each. Columns took their heights from the column to their left alone, and now settle between both neighbors. Tubes keep their order and their crossings. Over 14 readable HPRC loci folded with graph-fold, tubes step a third less while they pass, and maps are 0.3% wider; example 3 draws 18% taller ([04c3a29](https://github.com/GMOD/tubemap-core/commit/04c3a29d3e279740a0b5921fd4b1a789faecc45f))

### Other Changes

- Preversion starts with own-deps, and @jbrowse/autogen moves from 2.0.0 to 2.0.2 ([ca24194](https://github.com/GMOD/tubemap-core/commit/ca2419467338f36ff8eafe3fca0d6322ba043d73))
- Third-party dev dependencies move to latest ([20591bd](https://github.com/GMOD/tubemap-core/commit/20591bde75d1fde30d3e95ebb1a0b1f9c744c64c))
- @jbrowse/autogen moves from 2.0.2 to 2.0.3 ([39fcf0b](https://github.com/GMOD/tubemap-core/commit/39fcf0bb2a12f85331e87e53fc1d772a0a1fca3b))

## [10.0.0](https://github.com/GMOD/tubemap-core/compare/v9.1.1...v10.0.0) (2026-12-25)

### Features

- **BREAKING** A haplotype of several walks counts once in a band, in the total its share is of and in its panel, by the largest count among its walks, as graph-fold counts it, where a band every haplotype takes read as 67% if one of two came in two pieces. A panel's haplotypeCount is now what its bands' shares are of: the whole view's counts each walk by its count, with the haplotypes identical to the reference, and a sample's own haplotypes are one each in its panel, where their shares counted other samples' on the same walk. haplotypesIn(tracks) gives hosts the same count ([6c16a6c](https://github.com/GMOD/tubemap-core/commit/6c16a6c09f747a3b50e5cbc96d97d25d5ab05434))
- **BREAKING** PlaceTubeMap, placeFacets and the facet functions take a PlacementSpec, the read filter with facet and walks where they apply, so stating reads.show or reads.stat to a placement, which its topology fixed and which did nothing, is a type error. A whole spec still goes in ([f663842](https://github.com/GMOD/tubemap-core/commit/f66384262466a71f824797e7b427d521e1fcdc7b))
- **BREAKING** Two nodes of one name, or two tracks or reads of one id, are refused by name. The later node answered to the name, so a walk took its length and bases for the other's, and a shape's id did not say whose it was. Number reads on from the haplotypes ([067e1a8](https://github.com/GMOD/tubemap-core/commit/067e1a88dabb93f95d5009b807c0516107ee9c30))

## [9.1.1](https://github.com/GMOD/tubemap-core/compare/v9.1.0...v9.1.1) (2026-12-25)

### Bug Fixes

- A tube of an uneven width, 2.3 px or a count's share of one, runs straight where it keeps its height, where rounding broke it into flat curves, more than half the curves of a map of an HPRC chr15 region at 2.3 px a tube. The curves beside them in a gap spread their turns without them, so at such widths most that change draw thicker and some thinner; whole px draw as they did ([c47ed3d](https://github.com/GMOD/tubemap-core/commit/c47ed3dee743c87e28a03786a591317fc5219c48))
- ReadMismatches marks an insertion a soft clip by the visit it is on, where it went by the entry's place in sequenceNew and marked one inside a read whose visits with no edit are left out ([4381401](https://github.com/GMOD/tubemap-core/commit/4381401551476fa550f5c972dd1685dd54265a3f))
- The panel of the only sample there is bands that sample's haplotypes alone, where it banded those that share the reference's walk too, as a panel beside another sample's does not ([bbb8559](https://github.com/GMOD/tubemap-core/commit/bbb85597356aa76e5cf40c90130b4947a2a9c264))
- A read passed among the haplotypes is laid out with the reads, 7 px wide and under their filters, where it crashed or was misplaced once nodes merged. Nodes are taken by the fields an input states, so one with an x or a y of its own no longer gives bounds of NaN, and an earlier layout's nodes, which have a hole at 0, merge where they crashed ([53d6da5](https://github.com/GMOD/tubemap-core/commit/53d6da5b1cc0d972289bc97f268d3fa782684f5a))
- A read draws the same whichever strand it is stored on, where without the merge step one stored on the reverse strand could put the node it inserts in its neighbour's column and loop. The node takes a column of its own, as a forward read gives it, which can stack the haplotypes in another order. A read that crosses an inversion still draws by how it is stored ([b592cdc](https://github.com/GMOD/tubemap-core/commit/b592cdc2dcd59648f2b52bcb2b8d2653cc1a3235))

## [9.1.0](https://github.com/GMOD/tubemap-core/compare/v9.0.0...v9.1.0) (2026-12-24)

### Bug Fixes

- Tracks, reads or visits that share one sequence, sequenceNew or edit lay out as they do with their own, where each node the layout turned was flipped once per track and a merge moved an edit once per read or visit, and maxOrder is documented as the last column's order, not the count of columns ([7afcb8f](https://github.com/GMOD/tubemap-core/commit/7afcb8fbd0eb60ab70240a53f0e7581d22bf0f92))

### Features

- A node may state boxWidth, the px it draws whatever the width scale, and merge: false, which keeps it out of the merge step, so a host can draw a stretch known by its length alone without stating a false sequenceLength, which merging added to its neighbors'. A boxWidth that is not a number of 0 or more, or a merge that is not true or false, is refused ([e6b8c59](https://github.com/GMOD/tubemap-core/commit/e6b8c5989b424fe9c884c517cf3da64a3f6e076e))

## [9.0.0](https://github.com/GMOD/tubemap-core/compare/v8.0.0...v9.0.0) (2026-12-23)

### Features

- **BREAKING** A width scale with a domain or range and no type is refused unless its field is stated, a stated field with no scale type is linear, and transform steps run once each in the order merge, unstrand, all as bandage-core reads them ([42412a1](https://github.com/GMOD/tubemap-core/commit/42412a1179b298b6378bcb2515d222a517770298))

## [8.0.0](https://github.com/GMOD/tubemap-core/compare/v7.1.1...v8.0.0) (2026-12-22)

### Features

- **BREAKING** Each tube that turns around is one path in shapes.turns, in place of shapes.corners and shapes.verticalRectangles, which drew it in five pieces. A turn is as wide all the way round as its tube, where it was 7 px at most and a 60 px band ran through a neck, and turns that ring each other bend about one centre, where a stack of 7 px corners met in a mitre. Maps with wide turns draw wider, banded ones by up to a quarter at ordinary sizes; maps where nothing turns are as they were ([6b09278](https://github.com/GMOD/tubemap-core/commit/6b09278cfb7d8038b4e9c51e8dc5579c03dae056))

### Other Changes

- A band leaves and enters a node at the node's own edge, where in a column of wider nodes it stopped at a narrow one and began again at the column's edge, so haplotypes seemed to end: at GSTM1 bands broke off beside every short allele ([6ef2c62](https://github.com/GMOD/tubemap-core/commit/6ef2c62974f566125bc27055f2e3d07638fe458e))

## [7.1.1](https://github.com/GMOD/tubemap-core/compare/v7.1.0...v7.1.1) (2026-12-22)

### Other Changes

- Where nodes are a base per character a gap widens for a wide tube that changes lanes only until it is 40 px, as at other widths, where it took 12 px over its 36: those maps draw up to 9% narrower than in 7.1.0, their tubes as thick as in 7.0.0 to within half a percent ([ed6fb01](https://github.com/GMOD/tubemap-core/commit/ed6fb01f9f04471aa28186bcc9fa07f361ed4d16))

## [7.1.0](https://github.com/GMOD/tubemap-core/compare/v7.0.0...v7.1.0) (2026-12-22)

### Other Changes

- A node's box is 9 px outside its tubes again where nodes are a base per character, from 5 in 7.0.0, whose edge ran through the bases pantubemap and ggtubemap write across its top; nodes and columns lie 8 px further apart there, and maps of any other width are as they were. Each node says how far its box reaches as pad, for hosts that hit-test it ([bf4cac1](https://github.com/GMOD/tubemap-core/commit/bf4cac12cf6c19ac9754259b796af3adfcb15611))

## [7.0.0](https://github.com/GMOD/tubemap-core/compare/v6.3.0...v7.0.0) (2026-12-22)

### Documentation

- Docs/coarse-tier.md draws a region of gfa-to-tabix's coarse tier, read from jbrowse.org, and scripts/coarse-tier-demo.ts draws six in one page, from 8 Mb around human 17q21.31 to all of chr1, each wrapped into rows with what every tube changes, from graphs scripts/coarse-tier-fixtures.ts fetches into test/fixtures/coarse-tier; a golden pins one ([d56af6d](https://github.com/GMOD/tubemap-core/commit/d56af6d82fd0bac2a50cfdc01853d2139fe94ca8))

### Other Changes

- A group of more than five curves that keeps its order spreads no more in all than its widest curve would alone, so a bundle stepping across a narrow gap flows as one, where the spreads of its curves added up to 0.8 of the gap and the bundle sheared into a kink, its last curves turning at the gap's end; a group that changes order keeps the 0.4 floor so its curves do not all cross at one x, and groups of five or fewer and lone curves draw as before ([d1a13bd](https://github.com/GMOD/tubemap-core/commit/d1a13bdeba27971e5319688afc4ae7ee10f773b9))
- Reverts d1a13bd: capping a large bundle's spread at its widest curve's thinned every tube of a steep bundle on the diagonal, which changes how tubes look more than the kink it removed was worth ([1431ac4](https://github.com/GMOD/tubemap-core/commit/1431ac439833bb9f4581357d14126cc42e876335))
- The golden test writes test/layout-appearance.txt, a line per golden and curve type giving how thin its tubes draw where they are thinnest, so a change to how tubes look reads as numbers in a diff rather than only as path strings; geometry tests hold lone tubes to seven eighths of their width on a diagonal up to twice their gap and groups of up to six to 0.85 up to their gap, which both curve-spread changes reverted on 2026-12-09 break; scripts/golden-sheet.ts draws every golden that differs from a revision, old above new, into one page to look at before landing ([f9ca53f](https://github.com/GMOD/tubemap-core/commit/f9ca53f3897a84b0abca46397d0c924edbebcc34))
- No call in tubemap-core spreads an array into its arguments, so facet bounds, a curve group's gap, a tube's end and the mismatches a node carries no longer throw "Maximum call stack size exceeded" once an array passes about 130,000 items: min and max fold through minOf and maxOf in src/minMax.ts, pushes go through pushAll in src/pushAll.ts, and the local/no-spread-arguments lint rule, the one graph-walks and bandage-core run, keeps them out of src and test alike ([b380612](https://github.com/GMOD/tubemap-core/commit/b380612231f2c067cbdc1a63566a9113ce063a75))
- Layout.ts is split by pass into spec, config, state, strand, orientation, merge, nodeOrder, nodeX, lanes, readLanes, bands, shapes and facets, where one file of 3,656 lines held them all; the package exports the same 59 values and the same types, and every golden is as it was ([d2c92af](https://github.com/GMOD/tubemap-core/commit/d2c92afa1f71cc9a5e3f144fc15718b6d354a22b))
- The shift that moves a column's tubes least is taken as a weighted median, where every candidate was costed against every tube: 464 haplotypes over 500 bubbles lay out in 2.2 s, from 4.0 s. Tubes of whole px draw as they did; where widths are fractions of a px, shifts that cost the same were told apart by rounding and are now taken in the order the tubes state them ([1ea12b0](https://github.com/GMOD/tubemap-core/commit/1ea12b0ed20828b02b176aa59615d497423376fb))
- LinkTracks makes tubes from a graph's links, to lay out as the reads beside its reference, so a graph that states no walks draws as a tube map, where the layout took only walks and reads: gfa-to-tabix's coarse tier is one, and draws regions of Mb and whole chromosomes ([c5b2a7b](https://github.com/GMOD/tubemap-core/commit/c5b2a7bd00390e713ef79b6b1543bdb41620e0c8))
- Tubes are ordered by where they go as well as where they come from, and each node or passing tube keeps the height its own tubes had where it has room, where tubes started in input order, each column followed the one to its left alone, and a column moved as one block ([3b527f0](https://github.com/GMOD/tubemap-core/commit/3b527f0d941da9513c3451825f176d734335e2c4))
- A read or band passes the columns it skips at one height, inside any longer one over it, where it lay under each column's nodes in turn and stepped up and down with them: 46,052 px of steps within the skips of the banded chr14 inversion, now none, and each skip's place is found once rather than once a column ([0fedb1f](https://github.com/GMOD/tubemap-core/commit/0fedb1f1f94021865f3a24f059848cee55d220e2))
- LinkTracks takes the first id its tracks get, which could be one another track has, and its comment and docs/coarse-tier.md say what it does where alleles branch, end or loop; the demo says of a tube that ends off the reference where it leaves it, where it called 67 of 89 a join between two alleles ([002c51e](https://github.com/GMOD/tubemap-core/commit/002c51e925b963347e3de95a8396df9a983a60d5))
- The lane order counts the crossings that are drawn: a tube's nearest other visit to the column before, which no step joins it to, no longer counts as crossing or pulls on a height, and tubes a turn runs across now count, for half. Over 1,400 random graphs with loops and inversions tubes cross 3% less often and turns run across 5% fewer; every golden is as it was. Fractional widths order tubes as whole ones do, where rounding told equal means and areas apart ([1f95779](https://github.com/GMOD/tubemap-core/commit/1f9577910422922020d40fe67c284704e6bbbb4c))
- Bands of unlike widths no longer cover each other where they meet a node, 8,000 overlapping reads lay out in 1 s of CPU, from 10 s, a node reaches the bottom of the reads inside it, and a thin tube draws thin across a wide gap ([d8a694c](https://github.com/GMOD/tubemap-core/commit/d8a694ca879ca4ef5b6ac2d178e32bd3ad07ad86))
- Merge joins a chain of nodes the graph states on both strands, where it ran only before the nodes were turned to face one way, so an HPRC chr16 inversion draws in 8 columns and 765 px, from 55 and 4,217; each node lists the input nodes it draws, and which way, as members ([eede0b3](https://github.com/GMOD/tubemap-core/commit/eede0b3ac027f6d18a4433f0cdcaf68acfd4fcc4))
- Tubes that turn around together ring each other, where each turn took the next 10 px out in the order it was drawn: in an HPRC chr14 inversion of 90 haplotypes turns cross tubes 1,803 times, from 3,905, and each other 6 times, from 1,437, and AMY1 draws 14% narrower and 11% shorter ([ff0a9c4](https://github.com/GMOD/tubemap-core/commit/ff0a9c4a23c14109fa4c90b0f79e9fcdd3f99d14))
- A band or link that only skips along a lone reference is drawn over it, where it hung under the tallest alleles it passes and crossed what leads to them: bands over C4 cross 15 times, from 20, with a third less travel, and no curve of the examples' bands draws thinner than 0.89 of its width, from 0.75 ([1b60d97](https://github.com/GMOD/tubemap-core/commit/1b60d97a1a52589f669c3fd73c9f5cf3cb759264))
- A node's box is drawn 5 px outside its tubes, from 9, nodes of a column lie 14 px apart, from 25, and columns 28 px, from 40, so NEGR1 draws 34% shorter, AMY1 19% shorter on top of its nested turns and chr15 14% narrower; a gap takes up to 12 px more where a wide tube changes lanes, so that tubes on average draw no thinner across it ([4dddb71](https://github.com/GMOD/tubemap-core/commit/4dddb71d33c373519aed27e0d4d442332bf5a5b8))
- Skips go over the reference only where nothing lies over the nodes they join, so a reference that loops no longer has one node's box raised into another, haplotypes run 12 px past the nodes they end in, from 20, so that two ending across the least gap do not touch, and a facet panel's lane changes keep the room beside turns that the whole view measured, where one in a thousand small panels drew a curve backwards ([dc7e0c2](https://github.com/GMOD/tubemap-core/commit/dc7e0c28c791cdaccb7da5298c044744f86c9a70))

## [6.3.0](https://github.com/GMOD/tubemap-core/compare/v6.2.0...v6.3.0) (2026-12-09)

### Other Changes

- Read lanes rank by the node at the left end of their run, the side the left-to-right sweep has already placed, and a read's row on a node ranks by the node or lane it meets in the column to its left, where gap lanes put the read that left a node earliest on top while nodes ranked entering reads the other way, lanes leaving a node leftward were flipped against its rows, and a read starting on a node could be pushed below one entering beside it, so reads between the same two places crossed in an X (23 of 1000 fuzzed graphs, 243 crossings in the chrM facet's panel 42) ([16eb0f5](https://github.com/GMOD/tubemap-core/commit/16eb0f5c775ab5018b944c7abe8311e54ef404fc))

## [6.2.0](https://github.com/GMOD/tubemap-core/compare/v6.1.0...v6.2.0) (2026-12-09)

### Documentation

- Docs/spec.md's dialect table lists $schema among the words the two readers share, since bandage-core 28.0.0 carries the key as this layout does, where the table had it as this layout's own and bandage-core's reader refusing it ([ce2ec60](https://github.com/GMOD/tubemap-core/commit/ce2ec6054dee179d3166c7376e8275b7410ec979))

### Other Changes

- The layout turns every haplotype stored back to front to run with the reference before it orders the nodes, so neither columns nor lanes depend on which way the graph stores a walk, where it turned them only for banding and a back-to-front walk took columns counted backwards: 529 of 630 fuzzed drawings changed when one walk was stored the other way, and on MICB-KIR3DL1 seven haplotypes drew apart from the seven that store the same walk forward ([a96d480](https://github.com/GMOD/tubemap-core/commit/a96d4806c7b74f6f02dd1f8b596136dddf3aff3c))
- A read leaves a node from its first base when that lies past where tracks leave the node, and arrives at its last base, through a curve or a turnaround, when that lies short of where they enter, where it drew back over the 4 px a node's bases run past those points and covered a read ending there: 14 of 1,200 fuzzed graphs under a linear width, whose short nodes are 0 px wide ([d136836](https://github.com/GMOD/tubemap-core/commit/d136836da0378c0432d553b5ed6ac17354177fc9))
- The layout never turns the ruler track, whose coordinates follow its stored order, where a ruler stored back to front on a track after the first was turned and its coordinates ran mirrored; a walk sharing no node with the reference reads the way the haplotypes settled before it walk its nodes, where a contig fragment inside an insertion was turned by node index against the haplotypes it shares; and a reference that visits a node twice is followed along the copy the walk is on ([b2b5d70](https://github.com/GMOD/tubemap-core/commit/b2b5d709a2cf64d3fab5927da7069cd6c6a841f3))
- The read curves of one gap turn between the innermost of their ends and run straight along their own lanes to their own, where d136836 let a read leaving from a base past the others, or arriving short of them, sort to the front of its group and fan over its own span, so neighbouring curves crossed by up to 170 px² in brca1 and in 7 of 60 fuzzed graphs ([c657c01](https://github.com/GMOD/tubemap-core/commit/c657c01fc261c1b0415ebc83b8b29452bd454ab8))
- A band panel keeps the orientation the whole view gives each haplotype, where bandHaplotypes oriented each panel's subset again and could turn a contig the whole view had settled by a haplotype outside the panel; the ruler is turned like any haplotype, its isCompletelyReverse flipped, which both hosts already read to walk a ruler from its stored first step, where b2b5d70 kept it as stored and every band ran reverse against a back-to-front ruler after the first track ([a51e30b](https://github.com/GMOD/tubemap-core/commit/a51e30b51221403a2848b0a4c1cd68f60e118e67))
- The layout refuses a track or read whose id is 1,000,000,000 or more, the ids that name bands, where such a read under banded tubes took the first band's id and drew edge to edge as that band, and hosts asking isBandId labelled it one ([fee8910](https://github.com/GMOD/tubemap-core/commit/fee8910a256ee61372336cb0e443b5cd31b54ce6))

## [6.1.0](https://github.com/GMOD/tubemap-core/compare/v6.0.0...v6.1.0) (2026-12-09)

### Documentation

- Docs/spec.md says what $schema is for, pointing an editor at a JSON Schema for the spec while the layout carries the key and does not read it, where it called the key the grammar's version, which bandage-core's graph grammar defines, though the grammar names none ([a5e1fb6](https://github.com/GMOD/tubemap-core/commit/a5e1fb6464e988378f09366fa24fe4fda785a2fc))
- Docs/spec.md states that TubeMapSpec is the tube-map dialect of the graph grammar bandage-core owns, in three tables read by both readers: the words the two share with one meaning, the words that are this layout's own, and bandage-core's words this layout refuses, where it said the tools share one set of words; a test reads every row and holds the reader to what the table says of it ([1c4d5ff](https://github.com/GMOD/tubemap-core/commit/1c4d5ff5d0cf75ad1b24bdbdb20399e7b7bec06c))
- Docs/upgrading-to-6.0.md, linked from the README's Docs list, says what a caller of 5.x changes, freq and frequency to count, a checked spec and host options, null refused and ReadPredicate a union, and groups what draws differently since 5.0.0 by nodes, tubes and bands, reads and panels, where a caller had the changelog's commit subjects alone; a test reads the spec the note shows ([19fe39b](https://github.com/GMOD/tubemap-core/commit/19fe39b23bc5d0c66c0169eaaf5edcb5b153b3eb))

### Other Changes

- README.md stops calling gbz-base an older source of these graphs, wording added on 2026-12-09 that the format, a 2026 publication, does not bear; gfa-to-tabix and @gmod/gfa-tabix keep their place first ([bd28d17](https://github.com/GMOD/tubemap-core/commit/bd28d17cdb3c96b8df9e4d1caf114bba8af13732))
- A tube width may state only its scale, { scale: { type: 'linear' } } or { scale: { type: 'log', invalid: 10 } }, and reads as by count, the field its default states, and {} reads as the default, where the reader answered that tubes.encoding.strokeWidth.field is required although docs/spec.md gives the key a default; a field other than count is still refused ([37d3c1a](https://github.com/GMOD/tubemap-core/commit/37d3c1a31c523dd68ebbf62792950b52798f7543))
- LayoutTopology throws naming the track or node and the field where a count, a sequenceLength, a firstNodeOffset, a finalNodeCoverLength or a mismatch's pos or length is stated and is not a finite number of 0 or more, checked in one pass over the inputs with the track that still states freq, where a count of NaN gave bounds of NaN and a count of "3" was read as 3 while a misspelt spec key threw ([c0f5698](https://github.com/GMOD/tubemap-core/commit/c0f56984d5616cd4a4674cb060b5508ed686fc28))

### Tests

- Test/fuzz.test.ts lays out 20 seeded random graphs under seven specs and holds each to the invariants the layout keeps today, the same output twice with its inputs untouched and equal to placing its topology, finite shapes inside bounds in every facet panel, filled columns whose nodes and haplotype lanes stand clear, reads of a node clear of each other at a base per character, each read end and edit over the base its input states merged or not, every panel as placeTubeMap places it alone, and every haplotype and read counted in the bands, naming the seed and the spec where one fails, and pnpm fuzz runs 2,000 graphs, where the generator and its checks were scratch scripts outside the repository ([ad0accb](https://github.com/GMOD/tubemap-core/commit/ad0accbcb840a6499ecd71855b88ebcf0e2793a1))

## [6.0.0](https://github.com/GMOD/tubemap-core/compare/v5.0.1...v6.0.0) (2026-12-09)

### Documentation

- Docs/layout.md's drawing example outlines only the nodes that are placed and says which those are, where it drew a node no visible track reaches as a path of NaN; docs/differences-from-upstream.md lists that raising a node's order raises the predecessors to its right, which upstream's always-false test never does, and states the row-sharing rule as one base between two reads, not none; the placeholder-frequency rule is described as the code applies it, to tubes that each have a frequency; sequenceNew is documented as free to leave out a visit with no mismatch ([2150664](https://github.com/GMOD/tubemap-core/commit/21506646deda3630266c381efa2dde339c58730a))

### Other Changes

- README.md names gfa-to-tabix's walk files, read by @gmod/gfa-tabix, as where the layout's graphs come from, under its opening paragraph and first in See also, where @gmod/gbz-base moves to the end as an older source ([d4f4d41](https://github.com/GMOD/tubemap-core/commit/d4f4d41a721386c22de6abd65e8b8f38b3bb1ad9))
- README.md's first example reads a region of the hosted HPRC walk file with @gmod/gfa-tabix and lays it out, in a section on gfa-to-tabix's walk files, and the hand-built bubble follows as its own section ([0f703a7](https://github.com/GMOD/tubemap-core/commit/0f703a775df2226570f9b3d7fb942db6154dfaa7))
- Update tsrs ([2a31dec](https://github.com/GMOD/tubemap-core/commit/2a31dec78e15924fcbdef31bff02713a50aff3fe))
- The nodes of one order slot that no haplotype visits stack one under the next, where they all took one y and drew over each other: 58 pairs of nodes off the reference under banded haplotypes in 9 of the 15 bundled graphs, the empty nodes of a sample panel, and two alleles that only reads visit ([2076566](https://github.com/GMOD/tubemap-core/commit/20765668e34f907df0484454df9d7beccc8e116e))
- Reads share a row of a node by the bases each covers along the node's forward strand, where a read's last base was counted from the node's left end and its first to the right end whichever way it went through, so a read ending or starting on a reverse visit drew over the read beside it at an inversion breakpoint and two bands could meet one edge of a node in one row ([e9b8bd2](https://github.com/GMOD/tubemap-core/commit/e9b8bd24ccad0b9ff1929075f7a911d7c8b55466))
- A band is as wide in a facet panel or under a read filter as in the whole view: its width is scaled to the busiest edge among every track and read of the topology, which the measuring placement records, where it was scaled to the busiest edge of the subset placed, so a 2-haplotype sample drew as wide as a 40-haplotype one and 4 reads in one read group as wide as 9 in the next ([7fcdf2f](https://github.com/GMOD/tubemap-core/commit/7fcdf2fe68e5d9af61a73eebec52c3e37ef7cb57))
- The one panel of an unfaceted placeFacets counts the reads placed in it, where it counted the bands that draw them: 16 for brca1's 132 reads under banded reads, and 38 reads for a graph with none under banded haplotypes; TubeMapLayout.reads is documented as holding the bands of a banded part ([6caadf1](https://github.com/GMOD/tubemap-core/commit/6caadf1bb37c936a14631ffaf230d468e6d4c8f4))
- A track passed among the reads is laid out as a read whatever its type, where one with no type was drawn as a haplotype, running 20 px past its first and last nodes whatever its offsets, and readMismatches placed none of its edits ([d3bcead](https://github.com/GMOD/tubemap-core/commit/d3bcead3c686b79b6d656a181f5a649dcf33576b))
- A read is kept whenever a chain of reads connects it to a node a haplotype visits, in whatever order the reads come, where a read none of whose nodes had an order when its turn came was dropped for good, so a read on nodes only a later read reaches was left out and its nodes went unplaced ([482f6b6](https://github.com/GMOD/tubemap-core/commit/482f6b6086156caab517124c5538fcc01f7a5ffe))
- The reference of banded haplotypes draws as one haplotype whatever its freq, as wide as a tube with no frequency under a log width and one haplotype's width under a linear one, and the haplotypes that share its walk draw as bands only where every haplotype is placed, where they widened the reference lane as well as banding beside it and were banded in every sample panel and reads panel; band ids run on from one panel of a stack to the next but for the haplotype bands of panels holding every haplotype, where a walk facet's reads panel started its haplotype bands again from the first id ([8e007ef](https://github.com/GMOD/tubemap-core/commit/8e007ef6a6af9677d57fe7ba5430898b916009e1))
- Merging nodes takes a read whose sequenceNew lists only some of its visits, giving each entry to the next visit of its node as readMismatches does, where it read the entries by position and failed on the first visit past them ([40e78d9](https://github.com/GMOD/tubemap-core/commit/40e78d959719bead5a40db9d93ae66b4214412db))
- ReadMismatches walks each read's path once, where it searched the path from its start for every node with an entry, which for 100 reads of 4,000 nodes took as long as the layout itself, 1.9 s ([509c809](https://github.com/GMOD/tubemap-core/commit/509c809d46edd12b9d832333842d37d6508d0456))
- ReadMismatches reads an unset firstNodeOffset or finalNodeCoverLength as 0 when it marks a soft clip, where an insertion at base 0 of a read that stated no offset went unmarked; bounds reaches the outer corner of a turnaround, where the outermost of two at the last column stood 1 px past maxX; a node the straightening pass turns is marked switched, as one the orientation vote turns is, where a reference stored back to front left its nodes reverse-complemented and unmarked ([9d68067](https://github.com/GMOD/tubemap-core/commit/9d680679d6529be820629c3383518069bed491ff))
- A linear nodes.encoding.width with neither end stated, { scale: { type: 'linear' } } as bandage-core's grammar spells a linear box, draws 100 bases a character, and one end stated beside the type keeps the other's default, where a linear scale without a domain drew at the log width and bandage-core had to state both ends to get it ([f3b177c](https://github.com/GMOD/tubemap-core/commit/f3b177cc4721b3d58680927f9f0e457198d17263))
- LayoutTubeMap, layoutTopology, placeTubeMap, placeFacets, facetReads, facetSamples and facetWalks check the spec and the host options they are given and throw one error listing every key or value they do not have at its path, worded as bandage-core's reader words its own, where a misspelt key drew as its default, a read filter on an unknown field or without gte placed no read, and a value of "6", a range of [6] or a domain of [0, 0] gave bounds of NaN; readTubeMapSpec and readTubeMapHost return the problems and tubeMapSpecOf and tubeMapHostOf throw them, and a fold step, tubes.stat route and a tube width by count are refused with where bandage-core's word goes instead ([26c42ed](https://github.com/GMOD/tubemap-core/commit/26c42ed7c45aa3d990fdedfaf500f1d3ba2161ec))
- The haplotypes a track stands for are its count, and a tube width reads them by field count, as bandage-core's grammar spells both, a field being the table column of that name, where the track field was freq and the width's field frequency; the scales and every default are as they were, so nothing draws differently, a tube width by frequency is refused naming count, and layoutTopology throws naming the track or read that still states freq, where an unmigrated host would have drawn every tube at its default width ([065b221](https://github.com/GMOD/tubemap-core/commit/065b22133894447648a02dcd220ae26b22b38a41))
- Reads.filter takes Vega-Lite's field predicates: one or more of gte, gt, lte and lt on mapping_quality or score, an unset value counting as 0, and equal or oneOf on read_group, sample_name and name, where an unset value is null, and on is_reverse, where it is false, where a predicate was mapping_quality at or above a cutoff alone; the reader refuses a field outside those, a predicate with no operator, an operator that does not fit its field and a bound that is not a finite number, each at its path ([c60a546](https://github.com/GMOD/tubemap-core/commit/c60a5465714c23870fd198b7c608f5fee15653d0))
- A spec may carry a top-level $schema string, the grammar's version, which the reader accepts and the layout does not read, where the key was refused as no key of a spec; docs/spec.md lists it in a table of the keys beside the parts ([c4209b2](https://github.com/GMOD/tubemap-core/commit/c4209b22afa104d71af27ff85eb550609f757329))

## [5.0.1](https://github.com/GMOD/tubemap-core/compare/v5.0.0...v5.0.1) (2026-12-09)

### Documentation

- Docs/layout.md's table of what layoutTubeMap returns is generated from the TSDoc of TubeMapLayout's members, through @jbrowse/autogen/api-tables' memberRows, so TypeScript moves to the 7.1 release candidate, 7.1.1-rc, whose API it reads, exempt from the release-age quarantine with its native binaries. Each field has its own row, where maxOrder and trackForRuler, and banded and bandMeta, shared one ([8546f79](https://github.com/GMOD/tubemap-core/commit/8546f792c2be4f5aec7f4fd0a41d3b6a17134d4f))
- Docs/differences-from-upstream.md links the viewer's own differences page, at docs/ in GMOD/pantubemap, where it named a doc/ path that does not exist ([76c61e0](https://github.com/GMOD/tubemap-core/commit/76c61e0906ee498958ae72a8921663cafd7eead4))

### Other Changes

- Name pantubemap at github.com/GMOD/pantubemap, where it moved from cmdcolin/pantubemap ([6cfef62](https://github.com/GMOD/tubemap-core/commit/6cfef62ea13231466bd5689575cd4d74795bf4c6))
- @jbrowse/autogen moves to 1.2.3 ([b2def1c](https://github.com/GMOD/tubemap-core/commit/b2def1cae90a807153caf4acbc986ceecf93445a))
- @jbrowse/autogen moves to 2.0.0, whose generators read TypeScript 7.1 ([9d06af5](https://github.com/GMOD/tubemap-core/commit/9d06af5daf681640fe440bf9302141f94b659cb8))
- A turned node's sequence keeps its case and IUPAC codes, where every base but an upper-case A, C, G or T became N; a panel draws each tube as wide as the unfaceted view, where the placeholder-frequency rule was judged over the panel's own haplotypes; an unnamed haplotype is no longer taken for the ruler's track when no track carries a ruler, which kept it out of the sample facet; a haplotype that steps on no node is left out, where the layout failed on undefined; band labels group digits as en-US whatever the machine's locale; a node outline reaches its node's extent when a value width draws it narrower than a character ([ea79d89](https://github.com/GMOD/tubemap-core/commit/ea79d89754e1ed7c527848a87c244798c8b55945))
- A lane change right to left widens the gap it crosses, where its rise went to the gap left of the column it lands in and a tall step back was left as little as 40 px: 17 of 105 such steps in the bundled graphs were cramped, by up to 80 px on MICB-KIR3DL1 ([523ec75](https://github.com/GMOD/tubemap-core/commit/523ec754fc7fec5e57e687935fa18e620f44202e))

## [5.0.0](https://github.com/GMOD/tubemap-core/compare/v4.0.0...v5.0.0) (2026-12-07)

### Features

- Docs/spec.md is the schema reference for the spec, the host options and the input nodes and tracks, its tables written by `pnpm autogen` from src/specKeys.ts, description tables the package exports and keyed by each type's keys, with typed examples of every node and tube width; CI runs `pnpm autogen --check`, and DEFAULT_CHAR_WIDTH and TUBE_WIDTH are exported for the tables' defaults ([5326c26](https://github.com/GMOD/tubemap-core/commit/5326c260df8beb1456e94e3d6d8fc0f781e0f2a0))
- **BREAKING** Facet gains WalkFacet and FACET_FIELDS gains walk, so a host that switches over facet.field or lists its values handles walk: a panel per lifted walk ([f1c42e6](https://github.com/GMOD/tubemap-core/commit/f1c42e604011288d6cbf59cda2eb5ae13a8539ad))

### Other Changes

- Pnpm autogen's runner and markdown helpers come from the published @jbrowse/autogen package, imported by the runner and the spec generator, where scripts/autogen/lib.ts kept a copy of them ([034fba2](https://github.com/GMOD/tubemap-core/commit/034fba22ecc5d5e30a59d4e6688506eee3413d75))
- The README keeps the install, the example, the spec and where to read on; what layoutTubeMap returns, drawing it, topology and placement and facets move to docs/layout.md, the checks and releasing to DEVELOPING.md, and the spec's keys are left to the generated docs/spec.md ([06fce1c](https://github.com/GMOD/tubemap-core/commit/06fce1c64cf229760533747ba5dd9cac70e8bc21))
- A test fails when docs/layout.md's table of what layoutTubeMap returns and the fields of TubeMapLayout differ ([bac8816](https://github.com/GMOD/tubemap-core/commit/bac8816c6d3f3bd9733ecf346e65a4e8a5c28a72))
- @jbrowse/autogen 1.2.1, and DEVELOPING.md, where the README's development section moved, names it in place of the copied lib.ts ([dc559ed](https://github.com/GMOD/tubemap-core/commit/dc559edcad33e3a3502f47a42d95718e9eab0374))
- Link the Pangenomes section of jbrowse.org's tutorials in place of a hand-picked few HPRC tutorials ([b6b4b17](https://github.com/GMOD/tubemap-core/commit/b6b4b17b0c3dbfb95492f2dcafc3208fbc9c99a8))
- Simplify the README: the spec section folded into the intro and docs/spec.md, DEVELOPING.md listed under Docs ([e31b6e1](https://github.com/GMOD/tubemap-core/commit/e31b6e1c60a6313cf44d2945a6c3f21d9960860e))
- Format with the oxfmt config the GMOD graph repos share: oxfmt 0.81.0, prose wrapped at 80, imports sorted with scripts left as written ([7149c2c](https://github.com/GMOD/tubemap-core/commit/7149c2c35de543ba94c7ddd396a1499f0e1cccfd))
- Update dependencies to their latest versions ([6179902](https://github.com/GMOD/tubemap-core/commit/61799020a82d2fe15eb16d4695f4630501ee80d0))
- Haplotubemap is pantubemap, at cmdcolin/pantubemap, and BandageJS panbandage, in the README, the docs and a comment. The changelog keeps the names its entries were written under ([13f70f1](https://github.com/GMOD/tubemap-core/commit/13f70f1041543b2aae41caa10e24cc358754ef80))

## [4.0.0](https://github.com/GMOD/tubemap-core/compare/v3.0.0...v4.0.0) (2026-12-03)

### Features

- **BREAKING** Node widths take the graph grammar's scale words, `identity` a base per character and `log` the default ([169326d](https://github.com/GMOD/tubemap-core/commit/169326d20dfba4b08721e03f5a3140466ef63b0e))

## [3.0.0](https://github.com/GMOD/tubemap-core/compare/v2.2.0...v3.0.0) (2026-12-03)

### Documentation

- A log tube width's invalid also stands for frequencies none of which is above 1, vg's placeholders ([9dece97](https://github.com/GMOD/tubemap-core/commit/9dece972bdad2b7e43353107b2192dd7cac2b0c7))

### Features

- **BREAKING** Options are one spec in bandage-core's graph grammar ([ff84c79](https://github.com/GMOD/tubemap-core/commit/ff84c796ecec08781dcd351f872146651c1686c1))

### Other Changes

- Dev dependencies are at their latest releases past the three-day quarantine: oxlint 1.95.0, oxfmt 0.80.0, oxlint-tsgolint 7.0.2009, tsrs 7.1.0-beta.tsrs5, vitest and @vitest/coverage-v8 5.1.2, and @types/node 26.6.11 ([811387f](https://github.com/GMOD/tubemap-core/commit/811387fb57a04443819def518724cdc9e3ab6c29))
- The tube map fork's links point at its new name, cmdcolin/haplotubemap ([59c8c9a](https://github.com/GMOD/tubemap-core/commit/59c8c9a0f268b7c96f4f5a4907e06980eb4e471b))

### Tests

- The brca1, hprc-chrM and micb-kir3dl1 fixtures are cut from the viewer's walk files at 100 bp of context ([63a78c3](https://github.com/GMOD/tubemap-core/commit/63a78c3e1dd34c006fa4e5345db35263c1e0a9de))

## [2.2.0](https://github.com/GMOD/tubemap-core/compare/v2.1.1...v2.2.0) (2026-11-23)

### Documentation

- The orientation rule and basesPerPixel among the differences from upstream ([0c90485](https://github.com/GMOD/tubemap-core/commit/0c904857ff902ca8188d8d65103386ae1925ee78))

### Features

- A rectangle its track travels right to left carries reverse, so a renderer can draw direction marks through an inversion ([c4f74ef](https://github.com/GMOD/tubemap-core/commit/c4f74ef3004dfe41e3aa143ae17e27d6503062f7))

### Other Changes

- Bump deps ([948d87c](https://github.com/GMOD/tubemap-core/commit/948d87cddb6d980238ed6c283ff1a008d392600d))
- Lint with oxlint, format with oxfmt and typecheck with tsrs, so the build moves to TypeScript 7 ([9ebde36](https://github.com/GMOD/tubemap-core/commit/9ebde367b256b5ffb97258def71476afceca7f2c))
- Banding turns a walk around by where it starts and ends on the reference, not by how many of its nodes it visits in reverse, so a haplotype that spends most of the window inside an inversion keeps its flanks forward and draws only the inverted block in reverse. ([7de7785](https://github.com/GMOD/tubemap-core/commit/7de7785d41f409172606ba528a70493299e729c9))
- BasesPerPixel sets the scale of the small node width, which is linear in length, so a caller picks how many bases a pixel stands for and structural variant sizes read; unset, small draws as before. ([b84047c](https://github.com/GMOD/tubemap-core/commit/b84047c5a2f78d92f9c98d853d712b85b2490ccc))
- Banding keeps a walk that visits the reference's nodes only one way in that direction, so a tandem copy stepping back past its start is not turned around ([74d4726](https://github.com/GMOD/tubemap-core/commit/74d47262f338945140a16ce36339bcbaf2ad9acd))

### Tests

- An HPRC chr15 fixture with structural variants, cut from the gfa-to-tabix walk file, where the reference is the minority allele at three sites ([a71c38b](https://github.com/GMOD/tubemap-core/commit/a71c38bc8343c93c3ac97d429a0946d983a7be93))
- Find the inverted block through nodeMap, which lint asks for over filter ([96be29f](https://github.com/GMOD/tubemap-core/commit/96be29f705fa690fc08bb0e20f3b8c3e8cfcd12c))

## [2.1.1](https://github.com/GMOD/tubemap-core/compare/v2.1.0...v2.1.1) (2026-11-23)

### Other Changes

- Raising a node's order settles each node to its right once, in the order the nodes stood, so a chain of bubbles behind an insertion no longer fills the queue with the square of its length and runs the heap out. ([a518aa8](https://github.com/GMOD/tubemap-core/commit/a518aa8786b7b29acc289241288dd5e92cac51b1))

## [2.1.0](https://github.com/GMOD/tubemap-core/compare/v2.0.1...v2.1.0) (2026-11-21)

### Chores

- Drop persisted checkout credentials and the publish job's cache ([1140aba](https://github.com/GMOD/tubemap-core/commit/1140aba587b7075a396972fad5c9578954a309c8))

### Features

- ReadColor and the read ramps, forward reds and reverse blues as JBrowse colours strands, so every tube map reader paints reads alike ([e4d9202](https://github.com/GMOD/tubemap-core/commit/e4d92024d78cdf6084a6fd50ce5e2aa692fd57f9))

### Other Changes

- Bump deps, drop unused dev deps and stale ignores ([1e45376](https://github.com/GMOD/tubemap-core/commit/1e45376ab9194b89fb9c493597b5a988ae8832cd))

## [2.0.1](https://github.com/GMOD/tubemap-core/compare/v2.0.0...v2.0.1) (2026-10-15)

### Bug Fixes

- Renumber node orders so none is left empty ([43060e7](https://github.com/GMOD/tubemap-core/commit/43060e7f24702d491b7e397047c64239083ae9d1))

## [2.0.0](https://github.com/GMOD/tubemap-core/compare/v1.1.0...v2.0.0) (2026-10-14)

### Bug Fixes

- Turning a reverse read around flips is_reverse and keeps sequenceNew absent ([ced82fe](https://github.com/GMOD/tubemap-core/commit/ced82fecba790e8a14f020f210875544f4d44537))
- Turnaround corners carry the track name ([6a2e228](https://github.com/GMOD/tubemap-core/commit/6a2e228489cc77cee99a495c16d982469b750459))

### Other Changes

- Rewrite AI-writing tropes in README and docs ([c02a045](https://github.com/GMOD/tubemap-core/commit/c02a045c1c5e4db5ad4b8771559d32aa8667f335))
- Restore claims changed by the tropes rewrite ([c4782df](https://github.com/GMOD/tubemap-core/commit/c4782dfb55fff3df33ad43efbafbe37a1a2efc93))
- Fold short verdict sentences into their neighbours ([d78aea0](https://github.com/GMOD/tubemap-core/commit/d78aea060729e8df74f3466c387595dbd345d548))
- Restore wording the tropes rewrite changed without a trope ([4039fb8](https://github.com/GMOD/tubemap-core/commit/4039fb82b3d44ad62dd498f280999d726715c710))
- Keep the active-voice and colon-lead-in fixes the restore undid ([1fe18b7](https://github.com/GMOD/tubemap-core/commit/1fe18b727c73f43a9ba5a7cfa36321024e76f40f))
- Trim README wordiness ([893eb2b](https://github.com/GMOD/tubemap-core/commit/893eb2be607780af9f9a3762a32167b133979642))
- ReadMismatches places a revisited node's edits on the right visit ([a3d5a39](https://github.com/GMOD/tubemap-core/commit/a3d5a39fad7011f14bb82b32d364787fc3ca3805))
- Fold generateSVGShapesFromPath's mirrored branches together ([cebaca5](https://github.com/GMOD/tubemap-core/commit/cebaca599f06ad3d04c1f7d3617126de390cd2d8))
- Name the lane-assignment lookups instead of re-indexing state.tracks ([b04cda1](https://github.com/GMOD/tubemap-core/commit/b04cda1f71743d5877571c0af3b3a497ff4cfb6c))
- Shorten read placement, order and width passes ([98820bf](https://github.com/GMOD/tubemap-core/commit/98820bfe3e183b2e730ab80296173deb6216d15a))
- Share one groupBy between geometry and the facet splits ([439e4b2](https://github.com/GMOD/tubemap-core/commit/439e4b29288e8e108b8d829d4eabaf33c56ba2e7))
- Remove the DEBUG switch and its console logging ([35e9fab](https://github.com/GMOD/tubemap-core/commit/35e9fab3760d66f71bc93a170bba5aff5fe71874))
- Test mirroredMismatch's strand flip directly ([4c412e3](https://github.com/GMOD/tubemap-core/commit/4c412e3cbf388e30b8bb88c64ed4afa829a1feb1))
- Reword three comments the tropes scan flagged ([6dc709c](https://github.com/GMOD/tubemap-core/commit/6dc709c8f30e9baa70d94ecabf717608c3358f87))

### Refactoring

- **BREAKING** Stop exporting four layout internals ([8555ffa](https://github.com/GMOD/tubemap-core/commit/8555ffa5ec11aca9812f7922a5a5d87797f8cf91))
- **BREAKING** Drop write-only lane-assignment fields and internal types ([fc8012f](https://github.com/GMOD/tubemap-core/commit/fc8012ff8759e60e26c2601faf21d877d5c9ff0b))

## [1.1.0](https://github.com/GMOD/tubemap-core/compare/v1.0.0...v1.1.0) (2026-10-12)

### Documentation

- List what this package adds and fixes relative to upstream ([e748c86](https://github.com/GMOD/tubemap-core/commit/e748c8615e956c31e926df1302cd14c1745c6e88))

### Other Changes

- Grow column gaps with the square root of a lane change's rise ([8be2cec](https://github.com/GMOD/tubemap-core/commit/8be2cec9bd56c2dfa17b005386e0ed2fa224ee75))
- Treat a read segment at y 0 as placed, and find the last band id without spreading ([9724ea3](https://github.com/GMOD/tubemap-core/commit/9724ea38e1811b36744abcc920b6342f8b46c817))
- Size bounds from the drawn shapes, so they hold tube ends and turnarounds ([617a54d](https://github.com/GMOD/tubemap-core/commit/617a54d4c253b85354724aabd622f5e3e1d5db27))

## [1.0.0](https://github.com/GMOD/tubemap-core/compare/v0.2.5...v1.0.0) (2026-10-11)

### Documentation

- Plainer README wording ([bb53568](https://github.com/GMOD/tubemap-core/commit/bb53568fd98061fc1d422867ae38c004b7218efa))
- Break up README walls of text ([c39912a](https://github.com/GMOD/tubemap-core/commit/c39912a05d50abfdb7be00c3abce73ae3ab56e77))

### Other Changes

- README lists ggtubemap among the users ([5c08abd](https://github.com/GMOD/tubemap-core/commit/5c08abd1323f627e403c07fb71374108e14953cf))
- README's see-also lists the graph repos and pangenome tutorials ([f8a80dc](https://github.com/GMOD/tubemap-core/commit/f8a80dcb45db4e7d8ad5dca67911aef3c4a778c7))

## [0.2.5](https://github.com/GMOD/tubemap-core/compare/v0.2.4...v0.2.5) (2026-10-10)

### Other Changes

- Add flattenPath and readMismatches for renderers outside the browser ([ba4f215](https://github.com/GMOD/tubemap-core/commit/ba4f2152baa58c8ea8f982899e72b547f85fdcae))

## [0.2.4](https://github.com/GMOD/tubemap-core/compare/v0.2.3...v0.2.4) (2026-10-10)

### Other Changes

- CurvePaths judges steepness at the width a squeezed gap draws, and gives the reference its spread first ([a28d63d](https://github.com/GMOD/tubemap-core/commit/a28d63dfb0efd5ece04be0d73c419a2694faf1c1))

## [0.2.3](https://github.com/GMOD/tubemap-core/compare/v0.2.2...v0.2.3) (2026-10-10)

### Other Changes

- A steep curve's outer edge turns late and its inner edge early, so it keeps its width ([93a9b84](https://github.com/GMOD/tubemap-core/commit/93a9b84255334b68777655f8b2ac104faadeb38d))

## [0.2.2](https://github.com/GMOD/tubemap-core/compare/v0.2.1...v0.2.2) (2026-10-10)

### Other Changes

- 'linear' widens a tube by its freq in whole tubes ([518f125](https://github.com/GMOD/tubemap-core/commit/518f1251cd49321c99fba672b6003c335d102847))

## [0.2.1](https://github.com/GMOD/tubemap-core/compare/v0.2.0...v0.2.1) (2026-10-05)

### Other Changes

- Stand alone as a root package with GMOD tooling ([2385dd6](https://github.com/GMOD/tubemap-core/commit/2385dd643293b21de03e1d39341a8f88504d5f3b))
- Pin layout goldens from fixtures of the viewer's layout inputs ([a89d1e3](https://github.com/GMOD/tubemap-core/commit/a89d1e303be0458a036f28077a22aeeebc8f645a))
- Typecheck under exactOptionalPropertyTypes ([8f6d265](https://github.com/GMOD/tubemap-core/commit/8f6d265e4c55a88e040bf2cac08d56e239ebaa11))
- Pass eslint and prettier ([747fbe0](https://github.com/GMOD/tubemap-core/commit/747fbe0e593793b3cb98b09d55df9e37d1d6fee3))
- Test on push and publish from v* tags with npm trusted publishing ([c41dce9](https://github.com/GMOD/tubemap-core/commit/c41dce959e70ac00a72b110816dacdebb3b88e4a))
- Rename to @jbrowse/tubemap-core and document development and releases ([b91598e](https://github.com/GMOD/tubemap-core/commit/b91598e4b6f6ea562476b5ded43a9ee2e9ba6eae))
- Document what layoutTubeMap returns and how to draw it ([deaaa8d](https://github.com/GMOD/tubemap-core/commit/deaaa8dd07cfd3d84148017794c4b78dc5686795))
- Footnote ([5d3d092](https://github.com/GMOD/tubemap-core/commit/5d3d0920cc06a841e6bfd02d90a21fd78402e6d0))

## [0.2.0](https://github.com/GMOD/tubemap-core/releases/tag/v0.2.0) (2026-10-05)

- First release as `@jbrowse/tubemap-core`; 0.1.0 and 0.2.0 also went out
  as `@gmod/tubemap-core`, now deprecated
- Breaking: shapes no longer carry `color` or `alpha`, and the `trackColor` and
  `trackAlpha` options are gone; color each shape from its track by `id`
- Breaking: `layout.coarsened` is a `Coarsenings` record keyed by layer data,
  not one `Coarsening`
- `layoutTopology` and `placeTubeMap` split the layout in two, and the read
  filters now run at placement
- `layers` bands haplotypes with reads on screen
- `placeFacets` and `parsePanSN` facet by read group, sample or haplotype sample

## [0.1.0](https://www.npmjs.com/package/@gmod/tubemap-core/v/0.1.0) (2026-09-27)

- First release, as `@gmod/tubemap-core` from the sequenceTubeMap viewer's
  `packages/tubemap-core`
