// How far beside its column each turn reaches, where a tube comes back through
// the column it has just left
import { TUBE_WIDTH } from './config.ts'
import { TURN_ROOM } from './spacing.ts'

import type { LayoutState } from './state.ts'
import type { Segment } from './types.ts'

interface Turn {
  // the segment it leads to
  to: Segment
  top: number
  bottom: number
  width: number
}

// The turns of a drawing: `offsets` has how many px of other turns lie between
// each and its column, by the segment it leads to, and `left` and `right` how
// many px the turns of each column take on that side
export interface Turns {
  offsets: Map<Segment, number>
  left: number[]
  right: number[]
}

// px between two turns, one round the other
const TURN_GAP = 3
// px between the rows of two turns that share a slot
const CLEAR = 2

// How far past its column a turn leaves its row, and the inner radius of the
// innermost
export const TURN_START = 5
export const TURN_RADIUS = 7

// The most px of turns that draw within the least gap there is, across the lane
// changes: one tube or read
const LONE_TURN = TUBE_WIDTH + TURN_GAP

// The px beside a column that lane changes leave to turns that take so many
export function turnReach(px: number): number {
  return px <= LONE_TURN ? 0 : px + TURN_ROOM
}

// The px a gap between columns takes for the turns on both sides of it
export function turnsRoom(left: number, right: number, columnGap: number) {
  const reach = turnReach(left) + turnReach(right)
  const facing =
    2 * (TURN_START + TURN_RADIUS) + left + right - TURN_GAP - columnGap
  return left + right === 0
    ? 0
    : reach === 0
      ? Math.max(TURN_ROOM, left > 0 && right > 0 ? facing : 0)
      : reach + TURN_ROOM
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
          width,
        })
      }
    })
  }
  const offsets = new Map<Segment, number>()
  // Each slot is as wide as its widest turn
  const place = (turns: readonly Turn[]) => {
    const slots = slotsOf(turns)
    const widths: number[] = []
    for (const { to, width } of turns) {
      const slot = slots.get(to)!
      widths[slot] = Math.max(widths[slot] ?? 0, width)
    }
    let px = 0
    const starts = widths.map(width => {
      const start = px
      px += width + TURN_GAP
      return start
    })
    slots.forEach((slot, segment) => {
      offsets.set(segment, starts[slot]!)
    })
    return px
  }
  return { offsets, left: left.map(place), right: right.map(place) }
}
