// A spec's sizes and steps, as the layout's passes read them

import { LETTERED_NODE_PAD, NODE_PAD, spacingAround } from './spacing.ts'

import type { Stat } from './readSpec.ts'
import type { Spacing } from './spacing.ts'
import type {
  LinearEnds,
  NodeWidth,
  Part,
  TopologyHost,
  TopologySpec,
  TubeWidth,
} from './spec.ts'

// sequenceTubeMap's character width. Nodes by a log or linear scale or a
// value always measure their outline padding by it and ignore `charWidth`.
export const DEFAULT_CHAR_WIDTH = 8.401

type NodeSizing =
  | { by: 'character'; charWidth: number }
  | { by: 'linear'; basesPerPixel: number }
  | { by: 'log' }
  | { by: 'value'; px: number }

type TubeSizing =
  | { by: 'value'; px: number }
  | { by: 'log'; invalid: number }
  | { by: 'linear'; pxPerHaplotype: number }

export interface LayoutConfig {
  merge: boolean
  unstrand: boolean
  showReads: boolean
  stats: Record<Part, Stat>
  nodeWidth: NodeSizing
  tubeWidth: TubeSizing
  spacing: Spacing
}

export const TUBE_WIDTH = 15

export const LINEAR_BASES_PER_CHARACTER = 100

// A width channel of either part, its members told apart by the scale's type
interface AnyWidth {
  value?: number
  field?: string
  scale?: LinearEnds & {
    type?: 'log' | 'identity' | 'linear'
    invalid?: number
  }
}

const scaleTypeOf = ({ field, scale }: AnyWidth) =>
  scale?.type ?? (field === undefined ? 'log' : 'linear')

function nodeSizing(width: AnyWidth, charWidth: number): NodeSizing {
  const type = scaleTypeOf(width)
  const { domain, range } = width.scale ?? {}
  return width.value !== undefined
    ? { by: 'value', px: width.value }
    : type === 'linear'
      ? {
          by: 'linear',
          basesPerPixel:
            (domain?.[1] ?? LINEAR_BASES_PER_CHARACTER) /
            (range?.[1] ?? DEFAULT_CHAR_WIDTH),
        }
      : type === 'identity'
        ? { by: 'character', charWidth }
        : { by: 'log' }
}

function tubeSizing(width: AnyWidth): TubeSizing {
  const { domain, range, invalid } = width.scale ?? {}
  return width.value !== undefined
    ? { by: 'value', px: width.value }
    : scaleTypeOf(width) === 'linear'
      ? {
          by: 'linear',
          pxPerHaplotype: (range?.[1] ?? TUBE_WIDTH) / (domain?.[1] ?? 1),
        }
      : { by: 'log', invalid: invalid ?? TUBE_WIDTH }
}

export function configFrom(
  spec: TopologySpec,
  host: TopologyHost,
): LayoutConfig {
  const steps = spec.transform ?? []
  const node: NodeWidth = spec.nodes?.encoding?.width ?? {}
  const tube: TubeWidth = spec.tubes?.encoding?.strokeWidth ?? {}
  const nodeWidth = nodeSizing(node, host.charWidth ?? DEFAULT_CHAR_WIDTH)
  return {
    merge: steps.some(step => step.type === 'merge'),
    unstrand: steps.some(step => step.type === 'unstrand'),
    showReads: spec.reads?.show ?? true,
    stats: {
      tubes: spec.tubes?.stat ?? 'identity',
      reads: spec.reads?.stat ?? 'identity',
    },
    nodeWidth,
    tubeWidth: tubeSizing(tube),
    spacing: spacingAround(
      nodeWidth.by === 'character' ? LETTERED_NODE_PAD : NODE_PAD,
    ),
  }
}
