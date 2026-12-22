import { nodePixelCoordinatesInX } from '../src/layout.ts'
import { readMismatches } from '../src/mismatches.ts'
import { isTurned, nodeOf, reverseComplement } from './fuzzGraphs.ts'

import type { TubeMapLayout } from '../src/layout.ts'
import type { InputTrack } from '../src/types.ts'
import type { FuzzGraph } from './fuzzGraphs.ts'

interface Cell {
  base: string
  flipped: boolean
}

// The bases under a node, left to right, by the nodes it says it draws
function cellsOf(
  members: readonly string[],
  seqOf: ReadonlyMap<string, string>,
): Cell[] {
  return members.flatMap(step => {
    const flipped = isTurned(step)
    const name = nodeOf(step)
    const { length } = seqOf.get(name)!
    return Array.from({ length }, (_, i) => ({
      base: `${name}:${flipped ? length - 1 - i : i}`,
      flipped,
    }))
  })
}

// The sequence of those nodes, each read as it is drawn
export const drawnSequence = (
  members: readonly string[],
  { nodes }: FuzzGraph,
) =>
  members
    .map(step => {
      const { seq } = nodes.find(({ name }) => name === nodeOf(step))!
      return isTurned(step) ? reverseComplement(seq) : seq
    })
    .join('')

const sorted = (drawn: ReadonlyMap<number, string[]>) =>
  new Map([...drawn].map(([id, marks]) => [id, marks.toSorted()]))

export function basesDrawnOver(layout: TubeMapLayout, graph: FuzzGraph) {
  const seqOf = new Map(graph.nodes.map(({ name, seq }) => [name, seq]))
  const cells = new Map(
    layout.nodes.flatMap(node => [
      [node.name, cellsOf(node.members, seqOf)] as const,
    ]),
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
  return sorted(drawn)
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
