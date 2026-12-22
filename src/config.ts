// A spec's sizes and steps, as the layout's passes read them

import { LETTERED_NODE_PAD, NODE_PAD, spacingAround } from './spacing.ts'

import type { Stat } from './readSpec.ts'
import type { Spacing } from './spacing.ts'
import type {
  NodeWidth,
  Part,
  TopologyHost,
  TopologySpec,
  TubeWidth,
  ZeroAnchored,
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

interface NodeWidthScale {
  type?: 'log' | 'identity' | 'linear'
  domain?: ZeroAnchored
  range?: ZeroAnchored
}

function scaledNodeSizing(
  { type, domain, range }: NodeWidthScale,
  charWidth: number,
): NodeSizing {
  return type === 'linear' ||
    (type === undefined && (domain !== undefined || range !== undefined))
    ? {
        by: 'linear',
        basesPerPixel:
          (domain ?? [0, LINEAR_BASES_PER_CHARACTER])[1] /
          (range ?? [0, DEFAULT_CHAR_WIDTH])[1],
      }
    : type === 'identity'
      ? { by: 'character', charWidth }
      : { by: 'log' }
}

function nodeSizing(width: NodeWidth, charWidth: number): NodeSizing {
  return 'value' in width
    ? { by: 'value', px: width.value }
    : scaledNodeSizing(width.scale ?? {}, charWidth)
}

function tubeSizing(width: TubeWidth): TubeSizing {
  if ('value' in width) {
    return { by: 'value', px: width.value }
  }
  const scale = width.scale
  if (scale?.type === 'linear') {
    const domain = scale.domain ?? [0, 1]
    const range = scale.range ?? [0, TUBE_WIDTH]
    return { by: 'linear', pxPerHaplotype: range[1] / domain[1] }
  }
  return { by: 'log', invalid: scale?.invalid ?? TUBE_WIDTH }
}

export function configFrom(
  spec: TopologySpec,
  host: TopologyHost,
): LayoutConfig {
  const steps = spec.transform ?? []
  const nodeWidth = nodeSizing(
    spec.nodes?.encoding?.width ?? {},
    host.charWidth ?? DEFAULT_CHAR_WIDTH,
  )
  return {
    merge: steps.some(step => step.type === 'merge'),
    unstrand: steps.some(step => step.type === 'unstrand'),
    showReads: spec.reads?.show ?? true,
    stats: {
      tubes: spec.tubes?.stat ?? 'identity',
      reads: spec.reads?.stat ?? 'identity',
    },
    nodeWidth,
    tubeWidth: tubeSizing(
      spec.tubes?.encoding?.strokeWidth ?? { field: 'count' },
    ),
    spacing: spacingAround(
      nodeWidth.by === 'character' ? LETTERED_NODE_PAD : NODE_PAD,
    ),
  }
}
