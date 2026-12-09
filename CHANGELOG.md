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
