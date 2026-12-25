import { isNumber, shown } from './values.ts'

import type { InputNode, InputTrack } from './types.ts'

interface Stated {
  owner: string
  field: string
  value: unknown
  required?: boolean
}

const sizesOfNode = ({
  name,
  sequenceLength,
  boxWidth,
}: InputNode): Stated[] => [
  { owner: `Node ${name}`, field: 'sequenceLength', value: sequenceLength },
  { owner: `Node ${name}`, field: 'boxWidth', value: boxWidth },
]

function sizesOfTrack(track: InputTrack): Stated[] {
  const owner = `Track ${track.name ?? track.id}`
  return [
    { owner, field: 'count', value: track.count },
    { owner, field: 'firstNodeOffset', value: track.firstNodeOffset },
    { owner, field: 'finalNodeCoverLength', value: track.finalNodeCoverLength },
    ...(track.sequenceNew ?? []).flatMap(({ nodeName, mismatches }) =>
      mismatches.flatMap(({ pos, length }): Stated[] => [
        {
          owner,
          field: `a mismatch on node ${nodeName} at pos`,
          value: pos,
          required: true,
        },
        {
          owner,
          field: `a mismatch on node ${nodeName} of length`,
          value: length,
        },
      ]),
    ),
  ]
}

// Band ids start here, so a band is told from any track or read by its id
export const BAND_ID_BASE = 1_000_000_000

const isUnsized = ({ value, required = false }: Stated) =>
  value === undefined ? required : !(isNumber(value) && value >= 0)

const isFlag = (value: unknown) =>
  value === undefined || typeof value === 'boolean'

// The first two of `items` with one key, or undefined where each has its own
function sharing<T>(items: readonly T[], keyOf: (item: T) => unknown) {
  const seen = new Map<unknown, T>()
  for (const item of items) {
    const key = keyOf(item)
    const first = seen.get(key)
    if (first !== undefined) {
      return [first, item] as const
    }
    seen.set(key, item)
  }
  return undefined
}

const namesOf = (tracks: readonly InputTrack[]) => {
  const names = tracks.flatMap(({ name }) => (name === undefined ? [] : [name]))
  return names.length === 0 ? '' : `, ${names.join(' and ')}`
}

export function unreadInput(
  nodes: readonly InputNode[],
  tracks: readonly InputTrack[],
) {
  const unmigrated = tracks.find(track => 'freq' in track)
  const unsized = [
    ...nodes.flatMap(sizesOfNode),
    ...tracks.flatMap(sizesOfTrack),
  ].find(isUnsized)
  const banded = tracks.find(track => track.id >= BAND_ID_BASE)
  // a layout's own nodes have a hole at 0, which flatMap skips and find does not
  const given = nodes.flatMap(node => [node])
  const unsaid = given.find(node => !isFlag(node.merge))
  const [twice] = sharing(given, node => node.name) ?? []
  const alike = sharing(tracks, track => track.id)
  return unmigrated
    ? `Track ${unmigrated.name ?? unmigrated.id} states freq, which is count since 6.0: the haplotypes a track stands for`
    : unsized
      ? `${unsized.owner} states ${unsized.field} ${shown(unsized.value)}, where it takes a number of 0 or more`
      : banded
        ? `Track ${banded.name ?? banded.id} states id ${banded.id}, where ids from ${BAND_ID_BASE.toLocaleString('en-US')} up name bands`
        : unsaid
          ? `Node ${unsaid.name} states merge ${shown(unsaid.merge)}, where it takes true or false`
          : twice
            ? `Two nodes are named ${twice.name}, where every node takes a name of its own`
            : alike
              ? `Two tracks or reads state id ${alike[0].id}${namesOf(alike)}, where each takes an id of its own`
              : undefined
}
