// docs/layout.md's table of what layoutTubeMap returns, from the TSDoc of
// TubeMapLayout's members

import { markdownTable, sourceHeader, writeBlocks } from '@jbrowse/autogen'
import { memberRows } from '@jbrowse/autogen/api-tables'

const GENERATOR = 'scripts/autogen/layout.ts'
const SOURCE = 'src/layout.ts'

writeBlocks(
  [
    {
      file: 'docs/layout.md',
      name: 'returns',
      content: [
        sourceHeader({
          what: "the TSDoc of `TubeMapLayout`'s members",
          path: SOURCE,
          url: `https://github.com/GMOD/tubemap-core/blob/main/${SOURCE}`,
        }),
        markdownTable(
          ['Field', 'Holds'],
          memberRows({ file: SOURCE, name: 'TubeMapLayout' }).map(m => [
            `\`${m.name}\``,
            m.description,
          ]),
        ),
      ].join('\n\n'),
    },
  ],
  GENERATOR,
)
