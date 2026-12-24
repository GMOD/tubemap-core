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
  const [unsaid] = nodes.flatMap(node => (isFlag(node.merge) ? [] : [node]))
  return unmigrated
    ? `Track ${unmigrated.name ?? unmigrated.id} states freq, which is count since 6.0: the haplotypes a track stands for`
    : unsized
      ? `${unsized.owner} states ${unsized.field} ${shown(unsized.value)}, where it takes a number of 0 or more`
      : banded
        ? `Track ${banded.name ?? banded.id} states id ${banded.id}, where ids from ${BAND_ID_BASE.toLocaleString('en-US')} up name bands`
        : unsaid
          ? `Node ${unsaid.name} states merge ${shown(unsaid.merge)}, where it takes true or false`
          : undefined
}
