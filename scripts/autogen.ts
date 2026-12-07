// Every generated block in the repo's docs, in one run: `pnpm autogen` writes
// them, `pnpm autogen --check` names each stale one and writes nothing
import { runAutogen } from '@jbrowse/autogen'

runAutogen([
  {
    name: 'spec reference',
    argv: [
      'node',
      '--experimental-strip-types',
      '--no-warnings',
      'scripts/autogen/spec.ts',
    ],
  },
  {
    name: 'layout reference',
    argv: [
      'node',
      '--experimental-strip-types',
      '--no-warnings',
      'scripts/autogen/layout.ts',
    ],
  },
])
