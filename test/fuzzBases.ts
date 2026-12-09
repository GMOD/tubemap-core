import { nodePixelCoordinatesInX } from '../src/layout.ts'
import { readMismatches } from '../src/mismatches.ts'
import { isTurned, nodeOf, reverseComplement } from './fuzzGraphs.ts'

import type { TubeMapLayout } from '../src/layout.ts'
import type { InputTrack } from '../src/types.ts'
import type { FuzzGraph, SequencedNode } from './fuzzGraphs.ts'

interface Cell {
  base: string
  flipped: boolean
}

interface Fit {
  node: SequencedNode
  flipped: boolean
}

const cellsOfFit = ({ node, flipped }: Fit) =>
  Array.from({ length: node.seq.length }, (_, i) => ({
    base: `${node.name}:${flipped ? node.seq.length - 1 - i : i}`,
    flipped,
  }))

function cellsFrom(
  seq: string,
  at: number,
  head: string,
  unused: readonly SequencedNode[],
): Cell[] | undefined {
  const fits = unused.flatMap((node): Fit[] => {
    const turned = reverseComplement(node.seq)
    return [
      ...(seq.startsWith(node.seq, at) ? [{ node, flipped: false }] : []),
      ...(seq.startsWith(turned, at) ? [{ node, flipped: true }] : []),
    ]
  })
  const own = at === 0 ? fits.filter(fit => fit.node.name === head) : []
  const fit =
    own.length === 1 ? own[0] : fits.length === 1 ? fits[0] : undefined
  const rest =
    fit &&
    cellsFrom(
      seq,
      at + fit.node.seq.length,
      head,
      unused.filter(node => node !== fit.node),
    )
  return at >= seq.length
    ? []
    : fit && rest
      ? [...cellsOfFit(fit), ...rest]
      : undefined
}

const sorted = (drawn: ReadonlyMap<number, string[]>) =>
  new Map([...drawn].map(([id, marks]) => [id, marks.toSorted()]))

// undefined where a merged node's sequence reads as its members in two ways
export function basesDrawnOver(layout: TubeMapLayout, graph: FuzzGraph) {
  const placed = layout.nodes.filter(node => node.order >= 0)
  const cells = new Map(
    placed.flatMap(node => {
      const read = cellsFrom(node.seq, 0, node.name, graph.nodes)
      return read ? [[node.name, read] as const] : []
    }),
  )
  const drawn = new Map<number, string[]>(
    layout.reads.map(read => {
      const first = read.path[0]!
      const last = read.path.at(-1)!
      const firstNode = layout.nodes[first.node!]!
      const lastNode = layout.nodes[last.node!]!
      const offset = read.firstNodeOffset ?? 0
      const cover = read.finalNodeCoverLength ?? 0
      return [
        read.id,
        [
          `end ${cells.get(firstNode.name)?.[first.isForward ? offset : firstNode.sequenceLength - 1 - offset]?.base}`,
          `end ${cells.get(lastNode.name)?.[last.isForward ? cover - 1 : lastNode.sequenceLength - cover]?.base}`,
        ],
      ]
    }),
  )
  for (const edit of readMismatches(layout)) {
    const read = layout.reads.find(({ id }) => id === edit.readId)
    const node = read?.path
      .flatMap(seg => (seg.node !== null && seg.y === edit.y ? [seg.node] : []))
      .map(index => layout.nodes[index]!)
      .find(candidate => {
        const [left, right] = nodePixelCoordinatesInX(candidate)
        return edit.x >= left - 1e-6 && edit.xEnd <= right + 1e-6
      })
    const [left, right] = node ? nodePixelCoordinatesInX(node) : [0, 1]
    const baseAt = (x: number) =>
      Math.round(((x - left) / (right - left)) * (node?.sequenceLength ?? 0))
    const under = (node && cells.get(node.name)) ?? []
    const covered = under.slice(baseAt(edit.x), baseAt(edit.xEnd))
    const seq =
      edit.seq !== undefined && covered[0]?.flipped
        ? reverseComplement(edit.seq)
        : (edit.seq ?? '')
    drawn.get(edit.readId)?.push(
      edit.type === 'insertion'
        ? `insertion between ${[
            under[baseAt(edit.x) - 1],
            under[baseAt(edit.x)],
          ]
            .map(cell => cell?.base ?? 'none')
            .toSorted()
            .join('|')} clip ${edit.softClip}`
        : `${edit.type} over ${covered
            .map(cell => cell.base)
            .toSorted()
            .join(',')} ${seq}`,
    )
  }
  return cells.size === placed.length ? sorted(drawn) : undefined
}

function basesStatedBy(
  read: InputTrack,
  lengthOf: ReadonlyMap<string, number>,
) {
  const first = read.sequence[0]!
  const last = read.sequence.at(-1)!
  const length = (step: string) => lengthOf.get(nodeOf(step))!
  const offset = read.firstNodeOffset ?? 0
  const cover = read.finalNodeCoverLength ?? 0
  return [
    `end ${nodeOf(first)}:${isTurned(first) ? length(first) - 1 - offset : offset}`,
    `end ${nodeOf(last)}:${isTurned(last) ? length(last) - cover : cover - 1}`,
    ...(read.sequenceNew ?? []).flatMap(({ nodeName, mismatches }, visit) => {
      const name = nodeOf(nodeName)
      const along = (pos: number) =>
        `${name}:${isTurned(nodeName) ? length(nodeName) - 1 - pos : pos}`
      return mismatches.map(edit => {
        const span = edit.length ?? edit.seq?.length ?? 0
        const seq =
          edit.seq !== undefined && isTurned(nodeName)
            ? reverseComplement(edit.seq)
            : (edit.seq ?? '')
        return edit.type === 'insertion'
          ? `insertion between ${[along(edit.pos - 1), along(edit.pos)].toSorted().join('|')} clip ${visit === 0 && edit.pos === offset}`
          : `${edit.type} over ${Array.from({ length: span }, (_, i) =>
              along(edit.pos + i),
            )
              .toSorted()
              .join(',')} ${seq}`
      })
    }),
  ]
}

export function basesStated(graph: FuzzGraph) {
  const lengthOf = new Map(
    graph.nodes.map(node => [node.name, node.seq.length]),
  )
  return sorted(
    new Map(
      graph.reads.flatMap(read =>
        read.sequence.length > 0
          ? [[read.id, basesStatedBy(read, lengthOf)] as const]
          : [],
      ),
    ),
  )
}
