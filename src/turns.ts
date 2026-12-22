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
// their rows overlap and neither holds the other. The search goes from the
// outermost slot in, to the first that holds a turn this one rings.
function slotsOf(turns: readonly Turn[]): Map<Segment, number> {
  // the turns of each slot, top to bottom
  const slots: Turn[][] = []
  const height = ({ top, bottom }: Turn) => bottom - top
  return new Map(
    turns
      .toSorted((a, b) => height(a) - height(b) || a.top - b.top)
      .map(turn => {
        let nearest = { slot: slots.length, at: 0 }
        for (let slot = slots.length - 1; slot >= 0; slot -= 1) {
          const held = slots[slot]!
          const at = firstToMeet(held, turn)
          if (!meets(held[at], turn)) {
            nearest = { slot, at }
          } else if (rings(turn, held, at)) {
            break
          }
        }
        ;(slots[nearest.slot] ??= []).splice(nearest.at, 0, turn)
        return [turn.to, nearest.slot]
      }),
  )
}

// The place in a slot of the first turn that does not end above this one
function firstToMeet(held: readonly Turn[], { top }: Turn): number {
  let low = 0
  let high = held.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (held[middle]!.bottom + CLEAR > top) {
      high = middle
    } else {
      low = middle + 1
    }
  }
  return low
}

const meets = (other: Turn | undefined, { bottom }: Turn): other is Turn =>
  other !== undefined && other.top < bottom + CLEAR

function rings(turn: Turn, held: readonly Turn[], from: number): boolean {
  for (let i = from; meets(held[i], turn); i += 1) {
    if (held[i]!.top >= turn.top && held[i]!.bottom <= turn.bottom) {
      return true
    }
  }
  return false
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
