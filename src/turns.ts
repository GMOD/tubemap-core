// How far beside its column each turn reaches, where a tube comes back through
// the column it has just left
import { maxOf } from './minMax.ts'
import { TURN_ROOM } from './spacing.ts'

import type { LayoutState } from './state.ts'
import type { Segment } from './types.ts'

interface Turn {
  // the segment it leads to
  to: Segment
  top: number
  bottom: number
}

// The turns of a drawing: `slots` has the slot of each by the segment it leads
// to, counting out from the column, and `left` and `right` how many each column
// has on that side
export interface Turns {
  slots: Map<Segment, number>
  left: number[]
  right: number[]
}

export const SLOT_PX = 10
// px between the rows of two turns that share a slot
const CLEAR = 2

// The px beside a column that lane changes leave to so many slots of turns. One
// alone draws within the least gap there is, across the lane changes.
export function turnReach(slots: number): number {
  return slots < 2 ? 0 : SLOT_PX * slots + TURN_ROOM
}

// The nearest slot to the column for each turn that is outside every turn within
// its own rows and shares no row with another in it. Turns cross only where
// their rows overlap and neither holds the other.
function slotsOf(turns: readonly Turn[]): Map<Segment, number> {
  const placed: { top: number; bottom: number; slot: number }[] = []
  const height = ({ top, bottom }: Turn) => bottom - top
  return new Map(
    turns
      .toSorted((a, b) => height(a) - height(b) || a.top - b.top)
      .map(({ to, top, bottom }) => {
        let slot = 0
        const taken = new Set<number>()
        for (const other of placed) {
          if (other.top >= top && other.bottom <= bottom) {
            slot = Math.max(slot, other.slot + 1)
          } else if (other.top < bottom + CLEAR && top < other.bottom + CLEAR) {
            taken.add(other.slot)
          }
        }
        while (taken.has(slot)) {
          slot += 1
        }
        placed.push({ top, bottom, slot })
        return [to, slot]
      }),
  )
}

export function placeTurns({ tracks, maxOrder }: LayoutState): Turns {
  const columns = () => Array.from({ length: maxOrder + 1 }, (): Turn[] => [])
  const left = columns()
  const right = columns()
  for (const { path, width } of tracks) {
    path.forEach((to, i) => {
      const from = path[i - 1]
      if (from?.order === to.order) {
        ;(to.isForward ? left : right)[to.order]!.push({
          to,
          top: Math.min(from.y!, to.y!),
          bottom: Math.max(from.y!, to.y!) + width,
        })
      }
    })
  }
  const slots = new Map<Segment, number>()
  const place = (turns: readonly Turn[]) => {
    const placed = slotsOf(turns)
    placed.forEach((slot, segment) => {
      slots.set(segment, slot)
    })
    return placed.size === 0 ? 0 : maxOf(placed.values()) + 1
  }
  return { slots, left: left.map(place), right: right.map(place) }
}
