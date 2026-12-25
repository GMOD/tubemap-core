// How a tube map draws, as a grammar of graphics, and what a host states beside
// it. readSpec.ts checks a spec, and config.ts reads one for the layout's passes.

import type {
  Bound,
  FacetField,
  ReadFacetField,
  ReadFlagField,
  ReadNumberField,
  ReadTextField,
  Stat,
} from './readSpec.ts'

// A step over the graph before layout. `merge` joins chains of nodes with no
// branch between them; `unstrand` drops strand from every band, so (+A→+B)
// and (-B→-A) band together. A fold is graph-fold's, which a host runs on the
// graph before it reaches this layout, so it is no step here.
export type TubeMapStep = { type: 'merge' } | { type: 'unstrand' }

// A part's tracks: the haplotype tubes, or the reads
export type Part = 'tubes' | 'reads'

// A linear scale through zero: `domain[1]` maps to `range[1]`
export type ZeroAnchored = readonly [0, number]

export interface LinearEnds {
  domain?: ZeroAnchored
  range?: ZeroAnchored
}

export interface LinearScale extends LinearEnds {
  type: 'linear'
}

// A width by a value, or by its one field. As in bandage-core's grammar, a
// channel stating its field is stated whole, its scale linear where it names
// no type, and one stating neither field nor value is the default, a log
// scale, with the scale keys it states laid over it.
export type WidthChannel<Field extends string, Log, Other = never> =
  | { value: number }
  | { field?: Field; scale: LinearScale | (Log & { type: 'log' }) | Other }
  | { field: Field; scale?: LinearEnds }
  | { scale?: Log & { type?: 'log' } }

// ggplot2's `width` aesthetic: a node is a box as long as its sequence, its
// scale named as bandage-core's graph grammar names a tube map's. By a log
// scale, the default, log2 of the length in characters; by an identity scale,
// Vega-Lite's length as the drawn value, a base per character at the host's
// `charWidth`, so a label's letters sit over their bases; by a linear scale,
// `domain[1]` bases to `range[1]` px (unset, 100 bases a character), a
// character narrower; by a value, that many px for every node.
export type NodeWidth = WidthChannel<'length', unknown, { type: 'identity' }>

// A haplotype tube's width. By a value, every tube that wide, counts unread.
// By `count`, the haplotypes a track stands for, under a log scale,
// sequenceTubeMap's (ln n + 1) × 4 px, and `invalid` px (15) for a tube with
// no count. Where each tube has a count and none is above 1 they are vg's
// placeholders, which count nothing, and every tube draws `invalid`, as
// sequenceTubeMap draws them. Under a linear scale, `domain[1]` haplotypes to
// `range[1]` px (unset, 15 px a haplotype), so widths compare as counts.
export type TubeWidth = WidthChannel<'count', { invalid?: number }>

type AtLeastOne<T> = { [K in keyof T]: Pick<T, K> & Partial<T> }[keyof T]

// One test of a value against members
type Membership<T> =
  | { equal: T; oneOf?: never; noneOf?: never }
  | { equal?: never; oneOf: readonly T[]; noneOf?: never }
  | { equal?: never; oneOf?: never; noneOf: readonly T[] }

// A read kept by every predicate draws. Vega-Lite's field predicates: bounds
// on a number, where an unset value counts as 0, and `equal`, `oneOf` or
// jbrowse's `noneOf` on text, where an unset value is null, or on a flag,
// where it is false.
export type ReadPredicate =
  | ({ field: ReadNumberField } & AtLeastOne<Record<Bound, number>>)
  | ({ field: ReadTextField } & Membership<string | null>)
  | ({ field: ReadFlagField } & Membership<boolean>)

// A lifted walk, as bandage-core's grammar names one; liftedWalkNames resolves
// the name
export interface LiftedWalk {
  name: string
}

// How a tube map draws, as a grammar of graphics: bandage-core's
// agent-docs/graph-grammar.md, the words GraphGenomeViewer, panbandage,
// pantubemap, ggbandage and ggtubemap share. layoutTopology reads
// `transform`, `nodes`, `tubes`, and `reads.show` and `reads.stat`
// (topologySpec); placement reads `reads.filter` and `facet`. Haplotypes draw
// first and the reads stack under them.
export interface TubeMapSpec {
  // where an editor finds a JSON Schema for the spec; carried, unread here
  $schema?: string | undefined
  // each at most once, in STEP_TYPES' order; unset is none
  transform?: readonly TubeMapStep[] | undefined
  nodes?:
    | { encoding?: { width?: NodeWidth | undefined } | undefined }
    | undefined
  // banded haplotypes leave the reference its own lane
  tubes?:
    | {
        stat?: Stat | undefined
        encoding?: { strokeWidth?: TubeWidth | undefined } | undefined
      }
    | undefined
  reads?:
    | {
        show?: boolean | undefined
        stat?: Stat | undefined
        filter?: readonly ReadPredicate[] | undefined
      }
    | undefined
  // the lifted walks, which a `walk` facet gives a panel each
  walks?: readonly LiftedWalk[] | undefined
  // one panel per value of this field, stacked
  facet?: { field: FacetField } | undefined
}

// What a host measures for the topology, beside the spec: its label font's
// character width, in px, which sizes nodes under an identity width
export interface TopologyHost {
  charWidth?: number | undefined
}

// One panel's subset. A read facet keeps every haplotype and the reads whose
// `field` is `key`, or that lack one when `key` is null. A sample facet keeps
// the reference and no reads, plus the haplotypes of sample `key`, or those
// with no PanSN sample when `key` is null; its `reads` panel keeps the
// reference and the reads.
export interface ReadFacet {
  field: ReadFacetField
  key: string | null
}

export type SampleFacet =
  | { field: 'sample'; key: string | null }
  | { field: 'sample'; reads: true }

// A walk facet keeps every haplotype and no reads, and its host draws walk
// `key`, a walk liftedWalkNames returns, lifted over the rest; its `reads`
// panel keeps the reference and the reads.
export type WalkFacet =
  | { field: 'walk'; key: string }
  | { field: 'walk'; reads: true }

export type Facet = ReadFacet | SampleFacet | WalkFacet

// What a host decides for a placement, beside the spec: the reads its user
// picked to show alone, and the one panel to place
export interface PlacementHost {
  focusReadNames?: readonly string[] | null | undefined
  panel?: Facet | undefined
}

export type LayoutHost = TopologyHost & Omit<PlacementHost, 'panel'>

// The part of a spec that placing a topology reads. A whole spec may be given,
// and what it states beside this the topology has fixed
export interface PlacementSpec {
  reads?: Pick<NonNullable<TubeMapSpec['reads']>, 'filter'> | undefined
}

// The parts of a spec a topology fixes. Stats and tube widths leave node
// order alone, but the topology measures x from placing every track and read
// under them.
export type TopologySpec = Pick<
  TubeMapSpec,
  'transform' | 'nodes' | 'tubes'
> & {
  reads?: Pick<NonNullable<TubeMapSpec['reads']>, 'show' | 'stat'> | undefined
}

// The parts of `spec` layoutTopology reads, so a host can key a cache of
// topologies on them
export function topologySpec(spec: TubeMapSpec): TopologySpec {
  const { transform, nodes, tubes, reads } = spec
  const kept: TopologySpec = { transform, nodes, tubes }
  if (reads?.show !== undefined || reads?.stat !== undefined) {
    kept.reads = { show: reads.show, stat: reads.stat }
  }
  return kept
}
