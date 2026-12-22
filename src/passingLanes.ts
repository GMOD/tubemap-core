// The lanes below the columns, for the reads and bands that pass a column
// without a node: a read over a bubble it skips, a deletion's band, the way back
// from an inversion. src/skipsOver.ts passes them over the columns instead, with y
// counting upward.
import type { Segment, Track } from './types.ts'

export function compareRanks(a: readonly number[], b: readonly number[]) {
  const differ = a.findIndex((value, i) => value !== b[i])
  return differ === -1 || differ >= b.length
    ? a.length - b.length
    : a[differ]! - b[differ]!
}

// A run of lanes ranks by the node at its left end, which the left-to-right
// sweep has placed: nearest column first, runs turning beside it nested
export function laneRank(read: Track, laneIndex: number) {
  const step = read.path[laneIndex]!.isForward ? -1 : 1
  let end = laneIndex
  while (read.path[end]!.node === null) {
    end += step
  }
  const { order, y } = read.path[end]!
  const turns = read.path[end - step]!.order === order
  return [-order, turns ? 1 : 0, turns ? -y! : y!]
}

// A stretch of a read's path with no node in it, which passes each column from
// `first` to `last` once
interface Run {
  read: Track
  segments: Segment[]
  first: number
  last: number
  rank: number[]
}

function runsOf(read: Track): Run[] {
  const runs: Run[] = []
  let segments: Segment[] = []
  read.path.forEach((segment, i) => {
    if (segment.node === null) {
      segments.push(segment)
    } else if (segments.length > 0) {
      const ends = [segments[0]!.order, segments.at(-1)!.order]
      runs.push({
        read,
        segments,
        first: Math.min(ends[0]!, ends[1]!),
        last: Math.max(ends[0]!, ends[1]!),
        rank: laneRank(read, i - 1),
      })
      segments = []
    }
  })
  return runs
}

interface Taken {
  top: number
  bottom: number
}

// What is drawn in a column so far, top to bottom, lanes that touch as one
function take(column: Taken[], { top, bottom }: Taken): void {
  const from = column.findIndex(taken => taken.bottom >= top)
  const start = from === -1 ? column.length : from
  let end = start
  let joined = { top, bottom }
  while (end < column.length && column[end]!.top <= bottom) {
    joined = {
      top: Math.min(joined.top, column[end]!.top),
      bottom: Math.max(joined.bottom, column[end]!.bottom),
    }
    end += 1
  }
  column.splice(start, end - start, joined)
}

// Gives each run one y, clear of every column it passes, from `bottoms`, where
// the nodes and haplotypes of each column end. The run that starts furthest right
// goes first, and those that start together go in the order of the rows they
// leave. Each lies under the runs inside it and the ones that start where it
// does, so no two cross on leaving or entering a node together, and otherwise
// takes the highest place free. Each source's runs lie under the source before's.
export function placePassingLanes(
  reads: readonly Track[],
  bottoms: readonly number[],
): void {
  const runs = reads.flatMap(runsOf)
  runs.sort(
    (a, b) =>
      a.read.sourceTrackID - b.read.sourceTrackID ||
      compareRanks(a.rank, b.rank),
  )
  const columns = bottoms.map((bottom): Taken[] => [{ top: -Infinity, bottom }])
  // the bottom of the lowest run from one column to another, by those columns
  let inside = bottoms.map(() => new Map<number, number>())
  let source: number | undefined
  for (const { read, segments, first, last } of runs) {
    if (read.sourceTrackID !== source) {
      source = read.sourceTrackID
      inside = bottoms.map(() => new Map<number, number>())
      columns.forEach((column, i) => {
        columns[i] = [{ top: -Infinity, bottom: column.at(-1)!.bottom }]
      })
    }
    let y = -Infinity
    for (let order = first; order <= last; order += 1) {
      y = Math.max(y, columns[order]![0]!.bottom)
      for (const [end, bottom] of inside[order]!) {
        y = end <= last || order === first ? Math.max(y, bottom) : y
      }
    }
    for (let order = first; order <= last; order += 1) {
      const blocking = columns[order]!.find(
        taken => taken.top < y + read.width && taken.bottom > y,
      )
      if (blocking !== undefined) {
        // look again from the first column at the lower place
        y = blocking.bottom
        order = first - 1
      }
    }
    for (const segment of segments) {
      segment.y = y
      take(columns[segment.order]!, { top: y, bottom: y + read.width })
    }
    inside[first]!.set(last, y + read.width)
  }
}
