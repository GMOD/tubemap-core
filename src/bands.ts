// Bands: one synthetic read per edge, standing for every read or haplotype that
// crosses it
import { groupBy } from './groupBy.ts'
import {
  besideReference,
  haplotypeKey,
  haplotypesOf,
  haplotypesOfSample,
  sumByHaplotype,
} from './haplotypes.ts'
import { BAND_ID_BASE } from './readInputs.ts'
import { READ_WIDTH } from './readLanes.ts'

import type { BandUnit, LayoutState } from './state.ts'
import type { HaplotypeShare, Track } from './types.ts'

// Sankey-mode synthesis: one synthetic "read" per (srcSigned → dstSigned) edge,
// fed through the normal placeReads/generateSVGShapesFromPath pipeline so the
// band gets the same lane assignment, loop topology and bezier shape as a real
// read. A read band takes its source's palette; a haplotype band carries its
// share of the haplotypes for the colorer to shade by.
//
// Synthetic-track ids live above this base so they don't collide with real
// track ids and so click/hover handlers can show count info instead of the
// per-read info dialog.
export const isBandId = (id: number) => id >= BAND_ID_BASE

// Build one synthetic read per (srcSigned → dstSigned) edge in `source`
// (real reads, or the alt haplotype tracks). The synthetic reads replace the
// real ones BEFORE placeReads runs, so:
//   • placeReads sees N_edges reads instead of N_reads (huge node-height win),
//   • each band gets a lane and an "right-down-left-up-right" loop topology
//     for free (placeReads handles reversals and out-of-order jumps),
//   • generateSVGShapesFromPath emits exactly one TrackCurve per band using
//     the same bezier as a real read — no special draw path needed.
//
// The synthetic track's `sequence` is just the two signed node names. After
// generateTrackIndexSequences runs, indexSequence is set and the rest of the
// layout follows.
export function buildBands(
  state: LayoutState,
  source: Track[],
  unit: BandUnit,
  {
    firstId,
    busiestElsewhere = 0,
    standsFor = haplotypesOf,
  }: {
    firstId: number
    busiestElsewhere?: number | undefined
    // how many reads or haplotypes the label and the share count a track as
    standsFor?: (track: Track) => number
  },
): { bands: Track[]; total: number; busiest: number } {
  // Aggregate by signed-edge key. Preserve orientation so e.g. (+A→+B) and
  // (-B→-A) stack as separate bands — they're different visual flows.
  interface EdgeAgg {
    sSigned: number
    dSigned: number
    sName: string
    dName: string
    // distinct reads or haplotypes, so a walk that loops back over an edge, or
    // crosses it both ways unstranded, counts once, as a haplotype does whose
    // pieces each cross it
    count: number
    // every crossing, loops included
    crossings: number
    // every crossing by the haplotypes a deduplicated walk stands for, which
    // sizes the band, in one sample's panel as in the whole view
    flow: number
    sourceTrackID: number
    // the read or haplotype counted last, and by how much
    holder: readonly Track[] | undefined
    held: number
  }
  const edges = new Map<number, EdgeAgg>()
  // One number per signed edge: signed indices run from -span to span.
  const span = state.nodes.length
  const edgeKey = (s: number, d: number): number =>
    (s + span) * (2 * span + 1) + d + span
  // Unstranded, (+A→+B) and (-B→-A) refer to the same underlying
  // graph connection, so both collapse into the smaller of their two keys;
  // whichever orientation is seen first determines the visual band direction.
  const unstrand = state.config.unstrand
  const crossed = new Map<Track, EdgeAgg[]>()
  for (const item of source) {
    const seq = item.indexSequence
    const across: EdgeAgg[] = []
    crossed.set(item, across)
    for (let i = 0; i < seq.length - 1; i += 1) {
      const sSigned = seq[i]!
      const dSigned = seq[i + 1]!
      const srcNode = state.nodes[Math.abs(sSigned)]!
      const dstNode = state.nodes[Math.abs(dSigned)]!
      const key = unstrand
        ? Math.min(edgeKey(sSigned, dSigned), edgeKey(-dSigned, -sSigned))
        : edgeKey(sSigned, dSigned)
      let edge = edges.get(key)
      if (edge === undefined) {
        edge = {
          sSigned,
          dSigned,
          sName: sSigned < 0 ? `-${srcNode.name}` : srcNode.name,
          dName: dSigned < 0 ? `-${dstNode.name}` : dstNode.name,
          count: 0,
          crossings: 0,
          flow: 0,
          sourceTrackID: item.sourceTrackID,
          holder: undefined,
          held: 0,
        }
        edges.set(key, edge)
      }
      edge.crossings += standsFor(item)
      edge.flow += haplotypesOf(item)
      across.push(edge)
    }
  }

  // One read or haplotype at a time, so that an edge need only remember the last
  const holders =
    unit === 'haplotype'
      ? [...groupBy(source, haplotypeKey).values()]
      : source.map(read => [read])
  let total = 0
  for (const holder of holders) {
    total += sumByHaplotype(holder, standsFor)
    for (const item of holder) {
      const weight = standsFor(item)
      for (const edge of crossed.get(item)!) {
        const held = edge.holder === holder ? edge.held : 0
        if (weight > held) {
          edge.count += weight - held
          edge.holder = holder
          edge.held = weight
        }
      }
    }
  }

  // A band's width grows from BAND_MIN_WIDTH to BAND_MAX_WIDTH with the square
  // root of its flow over the busiest edge's, so one heavy edge does not
  // thin the rest to nothing. The busiest edge is the topology's, so a band is
  // as wide in a panel or under a read filter as in the whole view.
  let maxEdgeCount = busiestElsewhere
  for (const edge of edges.values()) {
    maxEdgeCount = Math.max(maxEdgeCount, edge.flow)
  }
  const BAND_MIN_WIDTH = READ_WIDTH
  const BAND_MAX_WIDTH = 60
  const widthForCount = (c: number): number => {
    if (maxEdgeCount <= 1) {
      return BAND_MIN_WIDTH
    }
    return (
      BAND_MIN_WIDTH +
      (BAND_MAX_WIDTH - BAND_MIN_WIDTH) * Math.sqrt(c / maxEdgeCount)
    )
  }

  const synthetic: Track[] = []
  let i = 0
  for (const edge of edges.values()) {
    const id = firstId + i
    const share =
      unit === 'haplotype' ? { count: edge.count, total } : undefined
    const shareText = share === undefined ? '' : ` (${formatShare(share)})`
    const crossingsText =
      edge.crossings === edge.count
        ? ''
        : `, ${edge.crossings.toLocaleString('en-US')} crossings`
    const label = `${edge.count.toLocaleString('en-US')} ${unit}${edge.count === 1 ? '' : 's'}${shareText}${crossingsText}: Node ${edge.sName} → Node ${edge.dName}`
    state.bandMeta.set(id, { count: edge.count, label })
    // A band draws from its source node's edge to its target's, whatever its
    // offsets. They place it, as covering no base of either node:
    //   • firstNodeOffset = src.sequenceLength, past src's last base
    //   • finalNodeCoverLength = 0, before dst's first base
    // The crucial side effect is in placeReadSet's conflict check: at any
    // node B with an incoming edge (A→B) and an outgoing edge (B→C), the
    // incoming's finalNodeCoverLength=0 and the outgoing's firstNodeOffset=
    // B.length leave them with no horizontal overlap, so they share a single
    // lane. Node heights collapse from ~(N_in + N_out) lanes down to
    // ~max(N_in, N_out) lanes.
    //
    // Note: reverseReversedReads will swap firstNodeOffset/finalNodeCoverLength
    // for fully-reverse synthetics. The math works out: pre-flip values of
    // (srcLen, 0) become post-flip (newSrcLen, 0), which is the same pattern
    // — bands stay edge-only regardless of orientation.
    const srcLen = state.nodes[Math.abs(edge.sSigned)]!.sequenceLength
    synthetic.push({
      id,
      sourceTrackID: edge.sourceTrackID,
      type: 'read',
      // Human-readable so the name surfaces sensibly in any UI that uses it
      // (right-click → add to group, etc.) — and so trackTooltipText fallback
      // shows something meaningful.
      name: label,
      sequence: [edge.sName, edge.dName],
      indexSequence: [],
      path: [],
      // assignReadsToNodes keeps a width already set
      width: widthForCount(edge.flow),
      firstNodeOffset: srcLen,
      finalNodeCoverLength: 0,
      sequenceNew: [
        { nodeName: edge.sName, mismatches: [] },
        { nodeName: edge.dName, mismatches: [] },
      ],
      mapping_quality: 0,
      is_secondary: false,
      sample_name: null,
      read_group: null,
      score: edge.count,
      haplotypeShare: share,
    })
    i += 1
  }

  return { bands: synthetic, total, busiest: maxEdgeCount }
}

// Band every haplotype but the reference, which keeps its lane and the ruler.
// Undefined when no alternate crosses an edge: a haplotype that stays on one
// node makes no band, and its node would get no y from the read overlay.
export function bandHaplotypes(
  state: LayoutState,
  ref: Track,
  {
    firstId,
    busiestElsewhere,
    everyHaplotype,
  }: {
    firstId: number
    busiestElsewhere: number | undefined
    everyHaplotype: boolean
  },
) {
  // A deduplicated reference walk also stands for the haplotypes identical to
  // it through the window; where every haplotype is placed, those belong in
  // the bands, not the reference lane.
  const altHaplotypes = everyHaplotype
    ? besideReference(state.tracks, ref)
    : state.tracks.filter(track => track !== ref)
  if (altHaplotypes.length === 0) {
    return undefined
  }
  const banding = buildBands(state, altHaplotypes, 'haplotype', {
    firstId,
    busiestElsewhere,
    standsFor: everyHaplotype ? haplotypesOf : haplotypesOfSample,
  })
  return banding.bands.length > 0 ? banding : undefined
}

function formatShare({ count, total }: HaplotypeShare): string {
  const share = count / total
  if (share < 0.01) {
    return '<1%'
  }
  if (share > 0.99 && count < total) {
    return '>99%'
  }
  return `${Math.round(share * 100)}%`
}
