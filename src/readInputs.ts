import { isNumber, shown } from './values.ts'

import type { InputNode, InputTrack } from './types.ts'

interface Stated {
  owner: string
  field: string
  value: unknown
  required?: boolean
}

const sizesOfNode = ({ name, sequenceLength }: InputNode): Stated[] => [
  { owner: `Node ${name}`, field: 'sequenceLength', value: sequenceLength },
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

const isUnsized = ({ value, required = false }: Stated) =>
  value === undefined ? required : !(isNumber(value) && value >= 0)

export function unreadInput(
  nodes: readonly InputNode[],
  tracks: readonly InputTrack[],
) {
  const unmigrated = tracks.find(track => 'freq' in track)
  const unsized = [
    ...nodes.flatMap(sizesOfNode),
    ...tracks.flatMap(sizesOfTrack),
  ].find(isUnsized)
  return unmigrated
    ? `Track ${unmigrated.name ?? unmigrated.id} states freq, which is count since 6.0: the haplotypes a track stands for`
    : unsized
      ? `${unsized.owner} states ${unsized.field} ${shown(unsized.value)}, where it takes a number of 0 or more`
      : undefined
}
