// What each key of the spec, the host options and the inputs takes and does,
// which `pnpm autogen` prints as docs/spec.md. Each table is keyed by its
// type's keys, so a key added to a type fails typecheck until it has a row,
// and each example is typed, so one the layout cannot read fails too.
import {
  DEFAULT_CHAR_WIDTH,
  type NodeWidth,
  type PlacementHost,
  type ReadPredicate,
  type TopologyHost,
  TUBE_WIDTH,
  type TubeMapSpec,
  type TubeWidth,
} from './layout.ts'
import {
  BOUNDS,
  FACET_FIELDS,
  READ_FLAG_FIELDS,
  READ_NUMBER_FIELDS,
  READ_TEXT_FIELDS,
  STATS,
  STEP_TYPES,
} from './readSpec.ts'

import type { InputNode, InputTrack } from './types.ts'

export interface KeyDoc {
  takes: string
  default: string
  description: string
}

export interface PartDoc<K extends string> {
  description: string
  keys: Record<K, KeyDoc>
}

export interface VariantDoc<T> {
  spec: T
  description: string
}

type Part<K extends keyof TubeMapSpec> = NonNullable<TubeMapSpec[K]>

const words = (values: readonly unknown[]) =>
  values.map(value => `\`${String(value)}\``).join(', ')

const STAT_WORDS = words(STATS)

type Parts = Omit<TubeMapSpec, '$schema'>

export const SPEC_KEYS: Record<
  Exclude<keyof TubeMapSpec, keyof Parts>,
  KeyDoc
> = {
  $schema: {
    takes: 'text',
    default: 'none',
    description:
      'The URL of a JSON Schema for the spec, which an editor reads to check and complete it as it is written; the layout carries the key and does not read it',
  },
}

export const SPEC_PARTS: {
  transform: PartDoc<'type'>
  nodes: PartDoc<`encoding.${keyof NonNullable<Part<'nodes'>['encoding']>}`>
  tubes: PartDoc<
    | Exclude<keyof Part<'tubes'>, 'encoding'>
    | `encoding.${keyof NonNullable<Part<'tubes'>['encoding']>}`
  >
  reads: PartDoc<keyof Part<'reads'>>
  walks: PartDoc<keyof Part<'walks'>[number]>
  facet: PartDoc<keyof Part<'facet'>>
} = {
  transform: {
    description:
      "The steps run over the graph before layout, each at most once and in the order `merge`, `unstrand`, as bandage-core runs them; unset runs none. A fold of small variants is graph-fold's, which a host runs on the graph before it reaches this layout, so it is no step here.",
    keys: {
      type: {
        takes: words(STEP_TYPES),
        default: 'required',
        description:
          '`merge` joins each chain of nodes with no branch between, but for a node that states `boxWidth` or `merge: false`; `unstrand` drops strand from every band, so (+A→+B) and (-B→-A) band together',
      },
    },
  },
  nodes: {
    description: 'The nodes, which `layoutTopology` sizes and places.',
    keys: {
      'encoding.width': {
        takes: 'a node width, below',
        default: '`{ "scale": { "type": "log" } }`',
        description: "ggplot2's `width`, a node's length along the map",
      },
    },
  },
  tubes: {
    description:
      'The haplotypes. Banded haplotypes leave the reference its own lane, as wide as one haplotype: `invalid` px under a log width, where the bands draw its count.',
    keys: {
      stat: {
        takes: STAT_WORDS,
        default: '`identity`',
        description:
          'One tube per haplotype, or every haplotype but the reference as bands, one per edge',
      },
      'encoding.strokeWidth': {
        takes: 'a tube width, below',
        default: '`{ "field": "count", "scale": { "type": "log" } }`',
        description: "A haplotype tube's width",
      },
    },
  },
  reads: {
    description:
      'The reads, which stack under the haplotypes. `layoutTopology` reads `show` and `stat`, and placement reads `filter`.',
    keys: {
      show: {
        takes: '`true`, `false`',
        default: '`true`',
        description: 'Lay out the reads',
      },
      stat: {
        takes: STAT_WORDS,
        default: '`identity`',
        description:
          'One tube per read, or one band per edge as thick as the reads taking it',
      },
      filter: {
        takes: 'a list of read predicates, below',
        default: 'none',
        description:
          'The predicates a read must meet, every one, to be placed; a node that only filtered-out reads visit keeps its place',
      },
    },
  },
  walks: {
    description:
      "The lifted walks, bandage-core's word. A host draws them in their colors over the rest; the layout reads them only to give each a panel under a `walk` facet. `liftedWalkNames` resolves the names as bandage-core's resolver does, against the haplotypes the topology holds, so a walk the host leaves out lifts nothing.",
    keys: {
      name: {
        takes: "a walk's name",
        default: 'required',
        description:
          "The walk, by its name or a piece's, which lifts every piece of it (odgi's `:start-end`, vg's `[start-end]` and a fourth PanSN field mark a piece), or by the start of one walk's PanSN name up to a `#`; a name that begins several walks, or none, lifts nothing",
      },
    },
  },
  facet: {
    description:
      "One panel per value of a field, stacked by `placeFacets`, each at the topology's x.",
    keys: {
      field: {
        takes: words(FACET_FIELDS),
        default: 'one panel',
        description:
          '`read_group` or `sample_name` splits the reads and repeats every haplotype in each panel; `sample` splits the haplotypes by the sample in their PanSN names, keeps the reference in every panel, and places the reads in a last panel; `walk` gives each walk `walks` lifts a panel holding every haplotype, for its host to draw that walk lifted over the rest, and places the reads in a last panel, once `walks` lifts two or more; fewer leave one panel, as in the figure bandage-core draws',
      },
    },
  },
}

export const NODE_WIDTHS: readonly VariantDoc<NodeWidth>[] = [
  {
    spec: { scale: { type: 'log' } },
    description:
      "The default, also `{}`: log2 of the length, in characters, as bandage-core's grammar draws a tube map",
  },
  {
    spec: { scale: { type: 'identity' } },
    description:
      "A base per character, at the host's `charWidth`, so a label's letters sit over their bases, as sequenceTubeMap draws",
  },
  {
    spec: { scale: { type: 'linear' } },
    description:
      "Linear with neither end stated: 100 bases a character, as bandage-core's grammar spells a linear width",
  },
  {
    spec: { field: 'length', scale: { domain: [0, 100], range: [0, 1] } },
    description:
      'Linear, as a scale beside a stated `field` is where it names no type: 100 bases to the px, less a character, and never below 0',
  },
  { spec: { value: 84 }, description: 'Every node 84 px' },
]

export const TUBE_WIDTHS: readonly VariantDoc<TubeWidth>[] = [
  {
    spec: { scale: { type: 'log' } },
    description: `The default, also \`{}\`: sequenceTubeMap's (ln n + 1) × 4 px, and \`invalid\` px (${TUBE_WIDTH} unset) for a tube with no count, and for every tube when each has a count and none is above 1, vg's placeholders`,
  },
  {
    spec: { field: 'count', scale: { type: 'log', invalid: 10 } },
    description: 'The log scale, with 10 px for a tube with no count',
  },
  {
    spec: { field: 'count' },
    description:
      'Linear, as a stated `field` is where its scale names no type, at its unset ends',
  },
  {
    spec: {
      field: 'count',
      scale: { type: 'linear', domain: [0, 1], range: [0, TUBE_WIDTH] },
    },
    description: `Linear: \`domain[1]\` haplotypes to \`range[1]\` px, unset ${TUBE_WIDTH} px a haplotype, so widths compare as counts`,
  },
  {
    spec: { scale: { type: 'linear' } },
    description:
      'A scale stated alone is by `count`: here linear at its unset ends',
  },
  { spec: { value: 6 }, description: 'Every tube 6 px, counts unread' },
]

export const READ_PREDICATE_RULE = `A predicate is Vega-Lite's field predicate. One or more of ${words(BOUNDS)} bound a number, ${words(READ_NUMBER_FIELDS)}, where a read that states none counts as 0. \`equal\`, \`oneOf\` or \`noneOf\` tests ${words(READ_TEXT_FIELDS)}, where a read that states none is \`null\`, and ${words(READ_FLAG_FIELDS)}, where it is \`false\`.`

export const READ_PREDICATES: readonly VariantDoc<ReadPredicate>[] = [
  {
    spec: { field: 'mapping_quality', gte: 20 },
    description: 'The reads mapped at quality 20 or above',
  },
  {
    spec: { field: 'mapping_quality', gt: 0, lt: 60 },
    description: 'Those above 0 and below 60: every bound stated holds',
  },
  {
    spec: { field: 'is_reverse', equal: false },
    description: 'The reads on the forward strand',
  },
  {
    spec: { field: 'read_group', oneOf: ['tumor', 'normal'] },
    description: 'The reads of either read group',
  },
  {
    spec: { field: 'read_group', noneOf: ['normal'] },
    description:
      'The reads of every other read group, and those that state none',
  },
  {
    spec: { field: 'sample_name', equal: null },
    description: 'The reads that state no sample',
  },
]

export const HOST_KEYS: Record<
  keyof TopologyHost | keyof PlacementHost,
  KeyDoc
> = {
  charWidth: {
    takes: 'px',
    default: `\`${DEFAULT_CHAR_WIDTH}\``,
    description:
      "The label font's character width, which sizes nodes under an identity width; `layoutTopology` and `layoutTubeMap` take it",
  },
  focusReadNames: {
    takes: 'a list of read names, or `null`',
    default: 'every read',
    description:
      'The reads to place alone, as a user picks them; `placeTubeMap`, `placeFacets` and `layoutTubeMap` take it',
  },
  panel: {
    takes:
      'a panel\'s `facet`, `{ field, key }` or `{ field: "sample", reads: true }`',
    default: 'every track',
    description: 'The one panel `placeTubeMap` places',
  },
}

export const INPUT_NODE_KEYS: Record<keyof InputNode, KeyDoc> = {
  name: {
    takes: 'text',
    default: 'required',
    description: "The node's name, which tracks step on",
  },
  seq: {
    takes: 'bases',
    default: 'none',
    description: "The node's sequence, drawn as its label",
  },
  sequenceLength: {
    takes: 'bases',
    default: 'the length of `seq`',
    description: "The node's length, for a node with no `seq`",
  },
  boxWidth: {
    takes: 'px',
    default: 'by `nodes.encoding.width`',
    description:
      "The node's `pixelWidth`, to a whole px, whatever the width scale, for one drawn out of scale such as a stretch known by its length alone; its outline runs `pad` px past each side, its `sequenceLength` stays its own, and `merge` joins it to no other",
  },
  merge: {
    takes: '`true`, `false`',
    default: '`true`',
    description:
      'Whether the `merge` step may join the node to its neighbors; a host that marks or labels one node keeps it apart with `false`',
  },
}

export const INPUT_TRACK_KEYS: Record<keyof InputTrack, KeyDoc> = {
  id: {
    takes: 'a whole number',
    default: 'required',
    description:
      "The track's id, which its shapes carry and no other track or read may state",
  },
  name: { takes: 'text', default: 'none', description: "The track's name" },
  sequence: {
    takes: 'a list of node names',
    default: 'required',
    description:
      'The nodes it steps on, in order; `-name` is a reverse visit. A haplotype or read that steps on none is left out',
  },
  type: {
    takes: '`haplotype`, `read`',
    default: '`haplotype`',
    description:
      "Whether a track among the haplotypes is a haplotype or a read, which is laid out with the reads: it is left out where no chain of reads joins it to a haplotype, and it is not the ruler's track. A track passed among the reads is a read whatever it states",
  },
  count: {
    takes: 'a number of 0 or more',
    default: 'none',
    description:
      'How many haplotypes share the walk, which a tube width by `count` and a band read',
  },
  hidden: {
    takes: '`true`, `false`',
    default: '`false`',
    description:
      'Leave the haplotype, or a read among the haplotypes, out of the layout',
  },
  sourceTrackID: {
    takes: 'a whole number',
    default: 'required',
    description:
      "The file it came from; reads stack by it, and the first haplotype's, track 0's, is the reference",
  },
  indexOfFirstBase: {
    takes: 'a whole number',
    default: 'none',
    description:
      "The coordinate of its first base, which makes it the ruler's track",
  },
  isCompletelyReverse: {
    takes: '`true`, `false`',
    default: 'none',
    description:
      'Carried through for the host, and flipped on a haplotype the layout turns to run with the reference',
  },
  sequenceNew: {
    takes: 'a list of `{ nodeName, mismatches }`',
    default: 'none',
    description:
      "A read's mismatches by the node visited, in the order of its visits, which `readMismatches` places; a visit with none may be left out, but not of a read that visits a node twice",
  },
  firstNodeOffset: {
    takes: 'bases',
    default: '`0`',
    description: 'Where a read starts in its first node',
  },
  finalNodeCoverLength: {
    takes: 'bases',
    default: '`0`',
    description: 'How far a read covers its last node',
  },
  mapping_quality: {
    takes: 'a number',
    default: 'none',
    description: "A read's mapping quality, which `reads.filter` bounds",
  },
  is_secondary: {
    takes: '`true`, `false`',
    default: '`false`',
    description: 'A secondary alignment, which the layout leaves out',
  },
  is_reverse: {
    takes: '`true`, `false`',
    default: '`false`',
    description: 'A read on the reverse strand, which `readColor` colors blue',
  },
  sample_name: {
    takes: 'text or `null`',
    default: 'none',
    description: "A read's sample, a `facet.field`",
  },
  read_group: {
    takes: 'text or `null`',
    default: 'none',
    description: "A read's read group, a `facet.field`",
  },
  cigar_string: {
    takes: 'text',
    default: 'none',
    description: 'Carried through for the host; the layout does not read it',
  },
  score: {
    takes: 'a number',
    default: 'none',
    description: "A read's alignment score, which `reads.filter` bounds",
  },
}

// A spec stating every part, the page's example
export const EVERY_PART_SPEC: Required<{
  [K in keyof Parts]: NonNullable<Parts[K]>
}> = {
  transform: [{ type: 'merge' }, { type: 'unstrand' }],
  nodes: { encoding: { width: { scale: { type: 'log' } } } },
  tubes: {
    stat: 'band',
    encoding: {
      strokeWidth: { field: 'count', scale: { type: 'linear' } },
    },
  },
  reads: {
    show: true,
    stat: 'identity',
    filter: [{ field: 'mapping_quality', gte: 20 }],
  },
  walks: [{ name: 'HG002#1' }],
  facet: { field: 'sample' },
}
