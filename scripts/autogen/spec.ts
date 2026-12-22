import {
  code,
  markdownTable,
  sourceHeader,
  writeBlocks,
} from '@jbrowse/autogen'

// docs/spec.md's tables, from the description tables in src/specKeys.ts
import {
  EVERY_PART_SPEC,
  HOST_KEYS,
  INPUT_NODE_KEYS,
  INPUT_TRACK_KEYS,
  type KeyDoc,
  NODE_WIDTHS,
  READ_PREDICATE_RULE,
  READ_PREDICATES,
  SPEC_KEYS,
  SPEC_PARTS,
  TUBE_WIDTHS,
  type VariantDoc,
} from '../../src/specKeys.ts'

const PAGE = 'docs/spec.md'

const GENERATOR = 'scripts/autogen/spec.ts'

const header = (what: string) =>
  sourceHeader({ what, path: 'src/specKeys.ts', url: '../src/specKeys.ts' })

const keyTable = (prefix: string, keys: Record<string, KeyDoc>) =>
  markdownTable(
    ['Key', 'Takes', 'Default', 'What it does'],
    Object.entries(keys).map(([key, doc]) => [
      code(prefix === '' ? key : `${prefix}.${key}`),
      doc.takes,
      doc.default,
      doc.description,
    ]),
  )

const variantTable = (
  variants: readonly VariantDoc<unknown>[],
  does = 'Draws',
) =>
  markdownTable(
    ['Value', does],
    variants.map(({ spec, description }) => [code(spec), description]),
  )

// One line a top-level key
const json = (value: object) =>
  [
    '```json',
    '{',
    Object.entries(value)
      .map(
        ([key, entry]) => `  ${JSON.stringify(key)}: ${JSON.stringify(entry)}`,
      )
      .join(',\n'),
    '}',
    '```',
  ].join('\n')

function spec() {
  return [
    header("the spec's description tables"),
    'A spec stating every part:',
    json(EVERY_PART_SPEC),
    '### Top level',
    'The keys beside the parts.',
    keyTable('', SPEC_KEYS),
    ...Object.entries(SPEC_PARTS).flatMap(([part, { description, keys }]) => [
      `### ${code(part)}`,
      description,
      keyTable(
        part === 'transform' || part === 'walks' ? `${part}[]` : part,
        keys,
      ),
    ]),
    '### Node widths',
    '`nodes.encoding.width` takes one of these; each but the `value` may also state `field: "length"`, the only field. A channel that states its field is linear where its scale names no type, as in bandage-core\'s grammar, and one that states neither field nor value is the default with the scale keys it states laid over it. `domain` and `range` belong to a linear scale, and an end left out keeps its default.',
    variantTable(NODE_WIDTHS),
    '### Tube widths',
    '`tubes.encoding.strokeWidth` takes one of these; each but the `value` may also state `field: "count"`, the only field, which reads as a node width\'s does. `domain` and `range` belong to a linear scale, and `invalid` to a log one.',
    variantTable(TUBE_WIDTHS),
    '### Read predicates',
    `\`reads.filter\` takes a list of these. ${READ_PREDICATE_RULE}`,
    variantTable(READ_PREDICATES, 'Keeps'),
  ].join('\n\n')
}

function host() {
  return [
    header("the host options' description table"),
    keyTable('', HOST_KEYS),
  ].join('\n\n')
}

function inputs() {
  return [
    header("the inputs' description tables"),
    '### `InputNode`',
    keyTable('', INPUT_NODE_KEYS),
    '### `InputTrack`',
    'A haplotype or a read; the read fields are those vg extracts.',
    keyTable('', INPUT_TRACK_KEYS),
  ].join('\n\n')
}

writeBlocks(
  [
    { file: PAGE, name: 'spec', content: spec() },
    { file: PAGE, name: 'host', content: host() },
    { file: PAGE, name: 'inputs', content: inputs() },
  ],
  GENERATOR,
)
