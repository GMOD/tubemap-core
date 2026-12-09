# Developing

```sh
pnpm install
pnpm lint
pnpm format:check
pnpm typecheck
pnpm autogen --check
pnpm build
pnpm test --run
pnpm test:pack
```

- `pnpm autogen` rewrites the generated tables in `docs/spec.md` from
  `src/specKeys.ts`, with `@jbrowse/autogen`'s runner and markdown helpers

- `test/layoutDoc.test.ts` fails when `docs/layout.md`'s table and the fields of
  `TubeMapLayout` differ
- `test/layout.golden.test.ts` pins every shape and node position for the
  sequenceTubeMap demo examples and a few bundled graphs, under each option that
  picks a different layout path
- `test/fuzz.test.ts` lays out 20 seeded random graphs under seven specs and
  holds each to the layout's invariants, naming the graph's seed and the spec
  where one fails; `pnpm fuzz` runs 2,000 graphs, from `FUZZ_FIRST_SEED` where
  it is set
- `scripts/dump-viewer-fixtures.ts` regenerates the inputs in `test/fixtures`
  from a viewer checkout
- After an intended layout change,
  `pnpm test --run -u test/layout.golden.test.ts` rewrites the goldens in
  `test/layout-golden`, and `test/layout-appearance.txt` with them: a line per
  golden and curve type giving how thin its tubes draw where they are thinnest,
  so a change to how tubes look reads as numbers in the diff
- `node scripts/golden-sheet.ts [revision]` draws every golden that differs from
  `revision` (default `HEAD`), old above new, into `golden-sheet.html`; look at
  it, ordinary figures as well as the one a change was for, before landing a
  change to how tubes draw
- `test/geometry.test.ts` holds lone tubes and small groups to a floor of width
  on their diagonals, which a change to how curves spread must keep

`CHANGELOG.md` lists the changes in each version.

## Releasing

- `pnpm version <patch|minor|major>` runs the CI checks, bumps `version`, writes
  the changelog with git-cliff, tags `v<version>` and pushes the tag
- `.github/workflows/publish.yml` checks that the tag names the package version,
  tests, and publishes to npm with provenance
- A `release` job then creates a GitHub release with notes copied from
  `CHANGELOG.md`
