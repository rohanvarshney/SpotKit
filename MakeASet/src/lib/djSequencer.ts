// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import {
  ALL_CAMELOT_CODES,
  camelotToPitchAndMode,
  computeCohesionScore,
  formatDuration,
  getCompatibleCamelotKeys,
  parseCamelotCode,
} from './camelotEngine'
import type {
  AnalyzedTrack,
  CamelotCode,
  CohesionBreakdown,
  NarrationLogEntry,
  NarrationPhase,
  SequencerOptions,
  SequencerResult,
} from '../types/spotify'

const LARGE_CRATE_THRESHOLD = 400

// 24 Camelot indices: (num - 1) * 2 + (letter === 'B' ? 1 : 0)
function camelotToIndex(code: CamelotCode): number {
  const { num, letter } = parseCamelotCode(code)
  return (num - 1) * 2 + (letter === 'B' ? 1 : 0)
}

const HARMONIC_SCORE_TABLE = new Uint8Array(24 * 24)
const CAMELOT_PRIORITY_ORDER: Uint8Array[] = Array.from(
  { length: 24 },
  () => new Uint8Array(24),
)

;(() => {
  for (let a = 0; a < 24; a += 1) {
    const numA = Math.floor(a / 2) + 1
    const letterA = a & 1
    for (let b = 0; b < 24; b += 1) {
      const numB = Math.floor(b / 2) + 1
      const letterB = b & 1
      const rawDiff = Math.abs(numA - numB)
      const wheelDistance = Math.min(rawDiff, 12 - rawDiff)
      const sameMode = letterA === letterB

      let score: number
      if (wheelDistance === 0 && sameMode) {
        score = 50
      } else if (wheelDistance === 0 && !sameMode) {
        score = 46
      } else if (wheelDistance === 1 && sameMode) {
        score = 44
      } else if (wheelDistance === 1 && !sameMode) {
        score = 34
      } else if (wheelDistance === 2 && sameMode) {
        score = 28
      } else if (wheelDistance === 5 && sameMode) {
        score = 22
      } else {
        score = Math.max(4, 28 - wheelDistance * 4 - (sameMode ? 0 : 4))
      }
      HARMONIC_SCORE_TABLE[a * 24 + b] = score
    }

    const order = Array.from({ length: 24 }, (_, k) => k).sort(
      (k1, k2) =>
        HARMONIC_SCORE_TABLE[a * 24 + k2] - HARMONIC_SCORE_TABLE[a * 24 + k1],
    )
    CAMELOT_PRIORITY_ORDER[a] = Uint8Array.from(order)
  }
})()

export interface PackedTrackFeatures {
  camIdx: Uint8Array
  bpm: Float64Array
  energy: Float64Array
}

export function packTrackFeatures(
  tracks: AnalyzedTrack[],
): PackedTrackFeatures {
  const n = tracks.length
  const camIdx = new Uint8Array(n)
  const bpm = new Float64Array(n)
  const energy = new Float64Array(n)
  for (let i = 0; i < n; i += 1) {
    camIdx[i] = camelotToIndex(tracks[i].camelot)
    bpm[i] = tracks[i].bpm
    energy[i] = tracks[i].energy
  }
  return { camIdx, bpm, energy }
}

function scoreRawFeatures(
  camA: number,
  bpmA: number,
  energyA: number,
  camB: number,
  bpmB: number,
  energyB: number,
): number {
  const harmonicScore = HARMONIC_SCORE_TABLE[camA * 24 + camB]

  const absDiff = Math.abs(bpmA - bpmB)
  const halfTimeDiff = Math.abs(bpmA - bpmB * 2)
  const doubleTimeDiff = Math.abs(bpmA * 2 - bpmB)

  let effectiveBpmDiff = absDiff
  let usedHalfDoubleTime = false

  if (halfTimeDiff < absDiff && halfTimeDiff <= 6) {
    effectiveBpmDiff = halfTimeDiff
    usedHalfDoubleTime = true
  } else if (doubleTimeDiff < absDiff && doubleTimeDiff <= 6) {
    effectiveBpmDiff = doubleTimeDiff
    usedHalfDoubleTime = true
  }

  let bpmScore: number
  if (effectiveBpmDiff <= 0.5) {
    bpmScore = usedHalfDoubleTime ? 38 : 40
  } else if (effectiveBpmDiff <= 1.5) {
    bpmScore = usedHalfDoubleTime ? 36 : 39
  } else if (effectiveBpmDiff <= 3) {
    bpmScore = usedHalfDoubleTime ? 33 : 36
  } else {
    const penalty = usedHalfDoubleTime ? 4 : 0
    bpmScore = Math.max(0, Math.round(40 - effectiveBpmDiff * 2.1 - penalty))
  }

  const energyDiff = Math.abs(energyA - energyB)
  const energyScore =
    energyDiff <= 0.12
      ? 10
      : energyDiff <= 0.24
        ? 8
        : Math.max(1, Math.round(10 - energyDiff * 16))

  return Math.min(100, Math.max(0, harmonicScore + bpmScore + energyScore))
}

export function scorePackedPair(
  features: PackedTrackFeatures,
  i: number,
  j: number,
): number {
  if (i === j) return 100
  return scoreRawFeatures(
    features.camIdx[i],
    features.bpm[i],
    features.energy[i],
    features.camIdx[j],
    features.bpm[j],
    features.energy[j],
  )
}

export function computeFastCohesionScore(
  a: AnalyzedTrack,
  b: AnalyzedTrack,
): number {
  return scoreRawFeatures(
    camelotToIndex(a.camelot),
    a.bpm,
    a.energy,
    camelotToIndex(b.camelot),
    b.bpm,
    b.energy,
  )
}

function lowerBound(arr: Float64Array, target: number): number {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (arr[mid] < target) {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  return lo
}

interface NeighborCandidate {
  idx: number
  direct: number
  heuristic: number
}

interface CamelotBpmIndex {
  n: number
  features: PackedTrackFeatures
  bucketTracks: Int32Array[]
  bucketBpms: Float64Array[]
  trackBucket: Uint8Array
  trackPosInBucket: Int32Array
}

function buildCamelotBpmIndex(
  tracks: AnalyzedTrack[],
  features: PackedTrackFeatures,
): CamelotBpmIndex {
  const n = tracks.length
  const buckets: number[][] = Array.from({ length: 24 }, () => [])
  for (let i = 0; i < n; i += 1) {
    buckets[features.camIdx[i]].push(i)
  }

  const bucketTracks: Int32Array[] = new Array(24)
  const bucketBpms: Float64Array[] = new Array(24)
  const trackBucket = new Uint8Array(n)
  const trackPosInBucket = new Int32Array(n)

  for (let k = 0; k < 24; k += 1) {
    const list = buckets[k]
    list.sort((a, b) => {
      const bpmDiff = features.bpm[a] - features.bpm[b]
      if (bpmDiff !== 0) return bpmDiff
      return features.energy[a] - features.energy[b]
    })

    const m = list.length
    const tArr = new Int32Array(m)
    const bArr = new Float64Array(m)
    for (let pos = 0; pos < m; pos += 1) {
      const trackIdx = list[pos]
      tArr[pos] = trackIdx
      bArr[pos] = features.bpm[trackIdx]
      trackBucket[trackIdx] = k
      trackPosInBucket[trackIdx] = pos
    }
    bucketTracks[k] = tArr
    bucketBpms[k] = bArr
  }

  return {
    n,
    features,
    bucketTracks,
    bucketBpms,
    trackBucket,
    trackPosInBucket,
  }
}

class BucketCursorState {
  readonly visited: Uint8Array
  readonly remaining: Int32Array
  private readonly nextFree: Int32Array[]
  private readonly prevFree: Int32Array[]
  private readonly index: CamelotBpmIndex
  private readonly seenStamp: Int32Array
  private stamp = 0

  constructor(index: CamelotBpmIndex) {
    this.index = index
    this.visited = new Uint8Array(index.n)
    this.remaining = new Int32Array(24)
    this.nextFree = new Array(24)
    this.prevFree = new Array(24)
    this.seenStamp = new Int32Array(index.n)

    for (let k = 0; k < 24; k += 1) {
      const m = index.bucketTracks[k].length
      this.remaining[k] = m
      const nf = new Int32Array(m + 1)
      const pf = new Int32Array(m + 1)
      for (let i = 0; i <= m; i += 1) {
        nf[i] = i
        pf[i] = i
      }
      this.nextFree[k] = nf
      this.prevFree[k] = pf
    }
  }

  findNext(k: number, pos: number): number {
    const nf = this.nextFree[k]
    const m = nf.length - 1
    if (pos >= m) return m
    let x = pos < 0 ? 0 : pos
    while (nf[x] !== x) {
      x = nf[x]
    }
    let cur = pos < 0 ? 0 : pos
    while (cur !== x) {
      const nxt = nf[cur]
      nf[cur] = x
      cur = nxt
    }
    return x
  }

  findPrev(k: number, pos: number): number {
    if (pos < 0) return -1
    const pf = this.prevFree[k]
    const m = pf.length - 1
    let x = (pos >= m ? m - 1 : pos) + 1
    while (pf[x] !== x) {
      x = pf[x]
    }
    let cur = (pos >= m ? m - 1 : pos) + 1
    while (cur !== x) {
      const nxt = pf[cur]
      pf[cur] = x
      cur = nxt
    }
    return x - 1
  }

  markPermanentVisited(trackIdx: number): void {
    if (this.visited[trackIdx] === 1) return
    this.visited[trackIdx] = 1
    const k = this.index.trackBucket[trackIdx]
    const p = this.index.trackPosInBucket[trackIdx]
    this.remaining[k] -= 1
    this.nextFree[k][p] = this.findNext(k, p + 1)
    this.prevFree[k][p + 1] = this.findPrev(k, p - 1) + 1
  }

  queryTopNeighbors(
    currentIdx: number,
    limit: number,
    connectivity: Float64Array | null,
    connWeight: number,
    windowRadius: number,
    maxBucketsToScan = 24,
  ): NeighborCandidate[] {
    const { features, bucketTracks, bucketBpms } = this.index
    const curCam = features.camIdx[currentIdx]
    const curBpm = features.bpm[currentIdx]
    const order = CAMELOT_PRIORITY_ORDER[curCam]
    const maxConnBonus = connectivity ? 100 * connWeight : 0

    this.stamp += 1
    const activeStamp = this.stamp
    const top: NeighborCandidate[] = []

    const pushCandidate = (candIdx: number) => {
      if (this.seenStamp[candIdx] === activeStamp) return
      this.seenStamp[candIdx] = activeStamp
      const direct = scorePackedPair(features, currentIdx, candIdx)
      const heuristic =
        connectivity && connWeight > 0
          ? direct + connectivity[candIdx] * connWeight
          : direct

      if (top.length < limit) {
        top.push({ idx: candIdx, direct, heuristic })
        if (top.length === limit) {
          top.sort((a, b) => a.heuristic - b.heuristic)
        }
      } else if (heuristic > top[0].heuristic) {
        top[0] = { idx: candIdx, direct, heuristic }
        top.sort((a, b) => a.heuristic - b.heuristic)
      }
    }

    const bpmTargets: number[] = [curBpm]
    if (curBpm >= 90) bpmTargets.push(curBpm * 0.5)
    if (curBpm <= 125) bpmTargets.push(curBpm * 2)

    const bucketsLimit = Math.min(24, maxBucketsToScan)
    for (let o = 0; o < bucketsLimit; o += 1) {
      const k = order[o]
      if (this.remaining[k] <= 0) continue

      if (top.length === limit) {
        const upperBound = HARMONIC_SCORE_TABLE[curCam * 24 + k] + 50 + maxConnBonus
        if (upperBound <= top[0].heuristic) {
          break
        }
      }

      const bTracks = bucketTracks[k]
      const bBpms = bucketBpms[k]
      const m = bTracks.length

      for (let t = 0; t < bpmTargets.length; t += 1) {
        const targetBpm = bpmTargets[t]
        const insertPos = lowerBound(bBpms, targetBpm)

        let rPos = this.findNext(k, insertPos)
        let rCollected = 0
        while (rPos < m && rCollected < windowRadius) {
          const candIdx = bTracks[rPos]
          if (candIdx !== currentIdx && this.visited[candIdx] === 0) {
            pushCandidate(candIdx)
            rCollected += 1
          }
          rPos = this.findNext(k, rPos + 1)
        }

        let lPos = this.findPrev(k, insertPos - 1)
        let lCollected = 0
        while (lPos >= 0 && lCollected < windowRadius) {
          const candIdx = bTracks[lPos]
          if (candIdx !== currentIdx && this.visited[candIdx] === 0) {
            pushCandidate(candIdx)
            lCollected += 1
          }
          lPos = this.findPrev(k, lPos - 1)
        }
      }
    }

    // Fallback: if bounded window missed an available unvisited track (e.g. temp-visited lookahead)
    if (top.length === 0) {
      for (let o = 0; o < 24; o += 1) {
        const k = order[o]
        if (this.remaining[k] <= 0) continue
        const bTracks = bucketTracks[k]
        const m = bTracks.length
        let pos = this.findNext(k, 0)
        while (pos < m) {
          const candIdx = bTracks[pos]
          if (candIdx !== currentIdx && this.visited[candIdx] === 0) {
            pushCandidate(candIdx)
            break
          }
          pos = this.findNext(k, pos + 1)
        }
        if (top.length > 0) break
      }
    }

    top.sort((a, b) => b.heuristic - a.heuristic)
    return top
  }
}

export function computeCrateStats(tracks: AnalyzedTrack[]): {
  camelotCounts: Record<CamelotCode, number>
  bpmRange: { min: number; max: number; median: number }
} {
  const camelotCounts = Object.fromEntries(
    ALL_CAMELOT_CODES.map((code) => [code, 0]),
  ) as Record<CamelotCode, number>

  if (tracks.length === 0) {
    return {
      camelotCounts,
      bpmRange: { min: 0, max: 0, median: 0 },
    }
  }

  const bpms: number[] = []
  for (const track of tracks) {
    camelotCounts[track.camelot] = (camelotCounts[track.camelot] ?? 0) + 1
    bpms.push(track.bpm)
  }
  bpms.sort((a, b) => a - b)

  const mid = Math.floor(bpms.length / 2)
  const median =
    bpms.length % 2 === 0
      ? Math.round((bpms[mid - 1] + bpms[mid]) / 2)
      : bpms[mid]

  return {
    camelotCounts,
    bpmRange: {
      min: bpms[0],
      max: bpms[bpms.length - 1],
      median,
    },
  }
}

export function evaluateTrackSequence(
  orderedTracks: AnalyzedTrack[],
  allTracks: AnalyzedTrack[],
): Pick<
  SequencerResult,
  | 'orderedTracks'
  | 'unselectedTracks'
  | 'transitions'
  | 'avgCohesion'
  | 'minCohesion'
  | 'maxCohesion'
  | 'camelotCounts'
  | 'bpmRange'
> {
  const selectedIds = new Set(orderedTracks.map((t) => t.id))
  const unselectedTracks = allTracks.filter((t) => !selectedIds.has(t.id))
  const transitions: CohesionBreakdown[] = []

  let sumCohesion = 0
  let minCohesion = Infinity
  let maxCohesion = -Infinity

  for (let i = 1; i < orderedTracks.length; i += 1) {
    const breakdown = computeCohesionScore(
      orderedTracks[i - 1],
      orderedTracks[i],
    )
    transitions.push(breakdown)
    sumCohesion += breakdown.totalScore
    if (breakdown.totalScore < minCohesion) minCohesion = breakdown.totalScore
    if (breakdown.totalScore > maxCohesion) maxCohesion = breakdown.totalScore
  }

  const avgCohesion =
    transitions.length === 0
      ? orderedTracks.length > 0
        ? 100
        : 0
      : Math.round(sumCohesion / transitions.length)

  if (transitions.length === 0) {
    minCohesion = avgCohesion
    maxCohesion = avgCohesion
  }

  const { camelotCounts, bpmRange } = computeCrateStats(allTracks)

  return {
    orderedTracks,
    unselectedTracks,
    transitions,
    avgCohesion,
    minCohesion,
    maxCohesion,
    camelotCounts,
    bpmRange,
  }
}

export function findBestInsertionPosition(
  track: AnalyzedTrack,
  orderedTracks: AnalyzedTrack[],
): { index: number; deltaScore: number; newAvgCohesion: number } {
  if (orderedTracks.length === 0) {
    return { index: 0, deltaScore: 100, newAvgCohesion: 100 }
  }

  const ordFeatures = packTrackFeatures(orderedTracks)
  const candCam = camelotToIndex(track.camelot)
  const candBpm = track.bpm
  const candEnergy = track.energy

  const len = orderedTracks.length
  const edgeScores = new Float64Array(Math.max(0, len - 1))
  let baseSum = 0
  for (let idx = 1; idx < len; idx += 1) {
    const s = scorePackedPair(ordFeatures, idx - 1, idx)
    edgeScores[idx - 1] = s
    baseSum += s
  }

  let bestIdx = len
  let bestSum = -1

  for (let pos = 0; pos <= len; pos += 1) {
    let candidateSum = baseSum
    if (pos > 0 && pos < len) {
      candidateSum -= edgeScores[pos - 1]
    }
    if (pos > 0) {
      candidateSum += scoreRawFeatures(
        ordFeatures.camIdx[pos - 1],
        ordFeatures.bpm[pos - 1],
        ordFeatures.energy[pos - 1],
        candCam,
        candBpm,
        candEnergy,
      )
    }
    if (pos < len) {
      candidateSum += scoreRawFeatures(
        candCam,
        candBpm,
        candEnergy,
        ordFeatures.camIdx[pos],
        ordFeatures.bpm[pos],
        ordFeatures.energy[pos],
      )
    }
    if (candidateSum > bestSum) {
      bestSum = candidateSum
      bestIdx = pos
    }
  }

  const newTransitions = len
  const newAvgCohesion = Math.round(bestSum / Math.max(1, newTransitions))
  return {
    index: bestIdx,
    deltaScore: bestSum - baseSum,
    newAvgCohesion,
  }
}

interface PendingSeedLog {
  phase: NarrationPhase
  badge: string
  message: string
  detail?: string
  scoreImpact?: string
}

/**
 * Recursively & iteratively sequences an analyzed crate (or an optimal X-track subset)
 * using Camelot Wheel harmonic compatibility, BPM proximity (including half/double-time),
 * and energy continuity, emitting narrated live thought-process logs at every stage.
 */
export function sequencePlaylist(
  tracks: AnalyzedTrack[],
  options?: SequencerOptions,
): SequencerResult {
  const logs: NarrationLogEntry[] = []
  let stepCounter = 0

  const addLog = (
    phase: NarrationPhase,
    badge: string,
    message: string,
    detail?: string,
    scoreImpact?: string,
  ) => {
    stepCounter += 1
    logs.push({
      id: `log_${stepCounter}`,
      step: stepCounter,
      phase,
      badge,
      message,
      detail,
      scoreImpact,
    })
  }

  const n = tracks.length
  const { camelotCounts, bpmRange } = computeCrateStats(tracks)

  if (n === 0) {
    addLog('complete', 'LOCKED', 'No playable tracks available to sequence.')
    return {
      orderedTracks: [],
      unselectedTracks: [],
      transitions: [],
      avgCohesion: 0,
      minCohesion: 0,
      maxCohesion: 0,
      baselineCohesion: 0,
      branchesExplored: 0,
      backtracksCount: 0,
      iterativeImprovements: 0,
      narrationLogs: logs,
      camelotCounts,
      bpmRange,
    }
  }

  const requestedMax =
    options?.maxTracks && options.maxTracks > 0
      ? Math.min(options.maxTracks, n)
      : n
  const targetCount = requestedMax
  const isSubsetMode = targetCount < n

  // =========================================================================
  // PHASE 1: FULL CRATE HARMONIC & BPM CENSUS
  // =========================================================================
  const populatedKeys = ALL_CAMELOT_CODES.filter((c) => camelotCounts[c] > 0)
  const topKeysSorted = [...populatedKeys].sort(
    (a, b) => camelotCounts[b] - camelotCounts[a],
  )
  const topKeysText = topKeysSorted
    .slice(0, 5)
    .map((k) => `${k} (${camelotCounts[k]})`)
    .join(', ')

  addLog(
    'scan',
    'SCAN',
    `Mapped ${n.toLocaleString()} tracks across ${populatedKeys.length} song keys (${bpmRange.min}–${bpmRange.max} BPM, median ${bpmRange.median} BPM).`,
    `Top keys in crate: ${topKeysText}. Target mode: ${
      isSubsetMode
        ? `Optimal ${targetCount}-track subset out of ${n}`
        : `Full ${n}-track playlist arrangement`
    }.`,
  )

  if (n === 1) {
    const only = tracks[0]
    addLog(
      'complete',
      'LOCKED',
      `Single track "${only.name}" (${only.camelot} • ${only.bpm} BPM) locked as set.`,
    )
    return {
      orderedTracks: [only],
      unselectedTracks: [],
      transitions: [],
      avgCohesion: 100,
      minCohesion: 100,
      maxCohesion: 100,
      baselineCohesion: 100,
      branchesExplored: 1,
      backtracksCount: 0,
      iterativeImprovements: 0,
      narrationLogs: logs,
      camelotCounts,
      bpmRange,
    }
  }

  // Find strongest Camelot neighborhood & densest BPM pocket
  let bestNeighborhoodKey: CamelotCode = topKeysSorted[0] ?? '8A'
  let bestNeighborhoodCount = 0
  let bestNeighborhoodKeysList: CamelotCode[] = []

  for (const key of populatedKeys) {
    const compat = getCompatibleCamelotKeys(key)
    const family = Array.from(
      new Set([compat.exact, compat.relative, compat.fifthUp, compat.fifthDown]),
    )
    const sum = family.reduce((acc, code) => acc + (camelotCounts[code] ?? 0), 0)
    if (sum > bestNeighborhoodCount) {
      bestNeighborhoodCount = sum
      bestNeighborhoodKey = key
      bestNeighborhoodKeysList = family.filter((c) => camelotCounts[c] > 0)
    }
  }

  // Densest ±4 BPM pocket via O(N + U) frequency map
  const bpmFreq = new Map<number, number>()
  for (let i = 0; i < n; i += 1) {
    const b = Math.round(tracks[i].bpm)
    bpmFreq.set(b, (bpmFreq.get(b) ?? 0) + 1)
  }
  let bestBpmCenter = bpmRange.median
  let bestBpmPocketCount = 0
  for (const center of bpmFreq.keys()) {
    let count = 0
    for (let d = -4; d <= 4; d += 1) {
      count += bpmFreq.get(center + d) ?? 0
    }
    if (count > bestBpmPocketCount) {
      bestBpmPocketCount = count
      bestBpmCenter = center
    }
  }

  const bestKeyMeta = camelotToPitchAndMode(bestNeighborhoodKey)
  addLog(
    'cluster',
    'CLUSTER',
    `Identified dominant harmonic pocket around ${bestNeighborhoodKey} (${bestKeyMeta.musicalKey}) and ${bestBpmCenter - 4}–${bestBpmCenter + 4} BPM.`,
    `${bestNeighborhoodCount} tracks sit inside compatible song key neighbors (${bestNeighborhoodKeysList.join(' / ')}); ${bestBpmPocketCount} tracks cluster inside the core tempo pocket.${
      isSubsetMode
        ? ` Subsetting to ${targetCount} tracks allows pruning isolated tempo/key outliers.`
        : ''
    }`,
  )

  // =========================================================================
  // PHASE 2: MULTI-SEED RECURSIVE LOOKAHEAD SEARCH
  // =========================================================================
  const features = packTrackFeatures(tracks)
  const getScore = (i: number, j: number): number =>
    scorePackedPair(features, i, j)

  const isLargeCrate = n > LARGE_CRATE_THRESHOLD
  const spatialIndex = isLargeCrate
    ? buildCamelotBpmIndex(tracks, features)
    : null

  // Connectivity score per track: average of its top 4 outgoing cohesion scores
  const connectivity = new Float64Array(n)
  if (!isLargeCrate) {
    for (let i = 0; i < n; i += 1) {
      const topScores: number[] = []
      for (let j = 0; j < n; j += 1) {
        if (i === j) continue
        const s = getScore(i, j)
        if (topScores.length < 4) {
          topScores.push(s)
          topScores.sort((a, b) => a - b)
        } else if (s > topScores[0]) {
          topScores[0] = s
          topScores.sort((a, b) => a - b)
        }
      }
      connectivity[i] =
        topScores.length > 0
          ? topScores.reduce((a, b) => a + b, 0) / topScores.length
          : 50
    }
  } else {
    const staticState = new BucketCursorState(spatialIndex!)
    for (let i = 0; i < n; i += 1) {
      let cands = staticState.queryTopNeighbors(i, 4, null, 0, 4, 4)
      if (cands.length < 4) {
        cands = staticState.queryTopNeighbors(i, 4, null, 0, 4, 24)
      }
      let sum = 0
      for (let c = 0; c < cands.length; c += 1) {
        sum += cands[c].direct
      }
      connectivity[i] = cands.length > 0 ? sum / cands.length : 50
    }
  }

  const preferredIdx = options?.preferredOpenerId
    ? tracks.findIndex((t) => t.id === options.preferredOpenerId)
    : -1
  const preferredOpenerLocked = preferredIdx !== -1

  // Build candidate starting seed indices
  const seedIndices: number[] = []
  const addSeed = (idx: number) => {
    if (idx >= 0 && idx < n && !seedIndices.includes(idx)) {
      seedIndices.push(idx)
    }
  }

  const maxSeeds = isLargeCrate ? 3 : 6

  if (preferredOpenerLocked) {
    addSeed(preferredIdx)
  } else {
    // 1. Highest connectivity inside dominant Camelot neighborhood
    const clusterIndices = tracks
      .map((t, idx) => ({ t, idx }))
      .filter(({ t }) => bestNeighborhoodKeysList.includes(t.camelot))
      .sort((a, b) => connectivity[b.idx] - connectivity[a.idx])

    if (clusterIndices.length > 0) {
      addSeed(clusterIndices[0].idx)
    }

    // 2. Warm-up / rising tempo anchor inside dominant cluster (lower BPM, solid connectivity)
    const warmupCandidate = [...clusterIndices]
      .filter(({ idx }) => connectivity[idx] >= 72)
      .sort((a, b) => a.t.bpm - b.t.bpm)[0]
    if (warmupCandidate) {
      addSeed(warmupCandidate.idx)
    }

    // 3. Global highest connectivity tracks across distinct Camelot keys
    const byConnectivity = Array.from({ length: n }, (_, i) => i).sort(
      (a, b) => connectivity[b] - connectivity[a],
    )
    const usedSeedKeys = new Set<CamelotCode>(
      seedIndices.map((i) => tracks[i].camelot),
    )
    for (const idx of byConnectivity) {
      if (seedIndices.length >= maxSeeds) break
      if (!usedSeedKeys.has(tracks[idx].camelot)) {
        addSeed(idx)
        usedSeedKeys.add(tracks[idx].camelot)
      }
    }

    // 4. Fill remaining seed slots up to maxSeeds
    for (const idx of byConnectivity) {
      if (seedIndices.length >= Math.min(maxSeeds, n)) break
      addSeed(idx)
    }
  }

  // Baseline 1-step greedy sequence from seedIndices[0] for comparison
  const { baselineSeq, baselineSum } = (() => {
    const first = seedIndices[0]
    const seq: number[] = [first]
    let cur = first
    let total = 0

    if (!isLargeCrate) {
      const visited = new Uint8Array(n)
      visited[first] = 1
      for (let step = 1; step < targetCount; step += 1) {
        let bestNext = -1
        let bestScore = -1
        for (let j = 0; j < n; j += 1) {
          if (visited[j]) continue
          const s = getScore(cur, j)
          if (s > bestScore) {
            bestScore = s
            bestNext = j
          }
        }
        if (bestNext === -1) break
        visited[bestNext] = 1
        seq.push(bestNext)
        total += bestScore
        cur = bestNext
      }
    } else {
      const state = new BucketCursorState(spatialIndex!)
      state.markPermanentVisited(first)
      for (let step = 1; step < targetCount; step += 1) {
        const best = state.queryTopNeighbors(cur, 1, null, 0, 6)
        if (best.length === 0) break
        const nextIdx = best[0].idx
        state.markPermanentVisited(nextIdx)
        seq.push(nextIdx)
        total += best[0].direct
        cur = nextIdx
      }
    }
    return { baselineSeq: seq, baselineSum: total }
  })()

  const baselineCohesion =
    targetCount <= 1
      ? 100
      : Math.round(baselineSum / Math.max(1, targetCount - 1))

  let branchesExplored = 0
  let totalBacktracksCount = 0

  /**
   * Recursive lookahead evaluator returning the best discounted cumulative score
   * from `currentIdx` across `depth` steps ahead (used for n <= 400).
   */
  const recursiveLookahead = (
    currentIdx: number,
    visited: Uint8Array,
    unvisitedList: number[],
    stepsLeft: number,
    depth: number,
    beamWidth: number,
  ): number => {
    branchesExplored += 1
    if (depth <= 0 || stepsLeft <= 0) return 0

    const topCands: Array<{ idx: number; score: number }> = []
    for (let u = 0; u < unvisitedList.length; u += 1) {
      const cand = unvisitedList[u]
      if (visited[cand]) continue
      const score = getScore(currentIdx, cand)
      if (topCands.length < beamWidth) {
        topCands.push({ idx: cand, score })
        if (topCands.length === beamWidth) {
          topCands.sort((a, b) => a.score - b.score)
        }
      } else if (score > topCands[0].score) {
        topCands[0] = { idx: cand, score }
        topCands.sort((a, b) => a.score - b.score)
      }
    }

    if (topCands.length === 0) return 0

    const discount = depth === 2 ? 0.5 / 0.75 : 0.75
    let bestCumulative = -1

    for (let c = 0; c < topCands.length; c += 1) {
      const { idx, score } = topCands[c]
      visited[idx] = 1
      const childScore = recursiveLookahead(
        idx,
        visited,
        unvisitedList,
        stepsLeft - 1,
        depth - 1,
        Math.max(2, beamWidth - 1),
      )
      visited[idx] = 0
      const total = score + discount * childScore
      if (total > bestCumulative) {
        bestCumulative = total
      }
    }

    return bestCumulative
  }

  const runRecursiveSeedSmall = (seedIdx: number) => {
    const visited = new Uint8Array(n)
    const seq: number[] = [seedIdx]
    visited[seedIdx] = 1

    const seedLogs: PendingSeedLog[] = []
    let seedBacktracks = 0
    let directSum = 0

    const openerTrack = tracks[seedIdx]
    seedLogs.push({
      phase: 'recursive',
      badge: 'RECURSIVE',
      message: `${
        preferredOpenerLocked ? 'Locked user-selected opener' : 'Anchored opener'
      }: "${openerTrack.name}" (${openerTrack.camelot} • ${openerTrack.bpm} BPM).`,
      detail: `Exploring recursive lookahead branches across remaining ${
        n - 1
      } tracks to reach ${targetCount} tracks.`,
    })

    let unvisitedList: number[] = []
    for (let i = 0; i < n; i += 1) {
      if (i !== seedIdx) unvisitedList.push(i)
    }

    let milestoneCount = 0

    for (let step = 1; step < targetCount; step += 1) {
      const currentIdx = seq[seq.length - 1]
      const stepsRemaining = targetCount - step
      const unvisitedCount = unvisitedList.length

      const scored: Array<{
        idx: number
        direct: number
        heuristic: number
      }> = []

      for (let u = 0; u < unvisitedCount; u += 1) {
        const candIdx = unvisitedList[u]
        const direct = getScore(currentIdx, candIdx)
        const connBonus = connectivity[candIdx] * (isSubsetMode ? 0.04 : 0.08)
        scored.push({
          idx: candIdx,
          direct,
          heuristic: direct + connBonus,
        })
      }

      scored.sort((a, b) => b.heuristic - a.heuristic)

      const immediateTop = scored[0]
      let chosenIdx = immediateTop.idx
      let chosenDirect = immediateTop.direct

      const lookaheadDepth =
        stepsRemaining <= 1
          ? 0
          : unvisitedCount <= 140
            ? Math.min(2, stepsRemaining - 1)
            : unvisitedCount <= 340
              ? 1
              : 0

      if (lookaheadDepth > 0 && scored.length > 1) {
        const beamCount = Math.min(4, scored.length)
        const candidates = scored.slice(0, beamCount)

        let bestTrajectoryScore = -1
        let bestCandPos = 0
        const trajectoryScores: number[] = []

        for (let b = 0; b < candidates.length; b += 1) {
          const cand = candidates[b]
          visited[cand.idx] = 1
          const future = recursiveLookahead(
            cand.idx,
            visited,
            unvisitedList,
            stepsRemaining - 1,
            lookaheadDepth,
            3,
          )
          visited[cand.idx] = 0
          const trajectory = cand.direct + 0.75 * future
          trajectoryScores.push(trajectory)
          if (trajectory > bestTrajectoryScore) {
            bestTrajectoryScore = trajectory
            bestCandPos = b
          }
        }

        if (bestCandPos !== 0) {
          const picked = candidates[bestCandPos]
          chosenIdx = picked.idx
          chosenDirect = picked.direct
          seedBacktracks += 1
          totalBacktracksCount += 1

          const skippedTrack = tracks[immediateTop.idx]
          const chosenTrack = tracks[chosenIdx]
          if (seedLogs.length < 18) {
            seedLogs.push({
              phase: 'backtrack',
              badge: 'BACKTRACK',
              message: `Depth-${lookaheadDepth + 1} pivot at slot #${step + 1}: bypassed "${skippedTrack.name}" (${skippedTrack.camelot}, ${immediateTop.direct}%) for "${chosenTrack.name}" (${chosenTrack.camelot} • ${chosenTrack.bpm} BPM).`,
              detail: `Lookahead prevented a harmonic bottleneck down the chain, improving cumulative ${lookaheadDepth + 1}-step trajectory from ${Math.round(trajectoryScores[0])} → ${Math.round(bestTrajectoryScore)} pts.`,
              scoreImpact: `${chosenDirect}% immediate`,
            })
          }
        }
      }

      visited[chosenIdx] = 1
      seq.push(chosenIdx)
      directSum += chosenDirect
      unvisitedList = unvisitedList.filter((id) => id !== chosenIdx)

      const prevTrack = tracks[currentIdx]
      const nextTrack = tracks[chosenIdx]
      const breakdown = computeCohesionScore(prevTrack, nextTrack)
      const isInterestingTransition =
        breakdown.usedHalfDoubleTime ||
        (breakdown.harmonicScore >= 44 && step <= 4) ||
        (breakdown.wheelDistance === 1 && step % 4 === 0) ||
        breakdown.tier === 'clash'

      if (isInterestingTransition && milestoneCount < 6 && seedLogs.length < 18) {
        milestoneCount += 1
        seedLogs.push({
          phase: 'recursive',
          badge: 'RECURSIVE',
          message: `Slot #${step} → #${step + 1}: "${prevTrack.name}" → "${nextTrack.name}" (${breakdown.totalScore}% cohesion).`,
          detail: `${breakdown.harmonicLabel} • ${breakdown.bpmLabel}`,
          scoreImpact: `${breakdown.totalScore}% match`,
        })
      }
    }

    const avg =
      targetCount <= 1 ? 100 : directSum / Math.max(1, targetCount - 1)

    return {
      seq,
      sum: directSum,
      avg,
      seedBacktracks,
      seedLogs,
    }
  }

  const runRecursiveSeedLarge = (seedIdx: number) => {
    const state = new BucketCursorState(spatialIndex!)
    state.markPermanentVisited(seedIdx)
    const seq: number[] = [seedIdx]

    const seedLogs: PendingSeedLog[] = []
    let seedBacktracks = 0
    let directSum = 0

    const openerTrack = tracks[seedIdx]
    seedLogs.push({
      phase: 'recursive',
      badge: 'RECURSIVE',
      message: `${
        preferredOpenerLocked ? 'Locked user-selected opener' : 'Anchored opener'
      }: "${openerTrack.name}" (${openerTrack.camelot} • ${openerTrack.bpm} BPM).`,
      detail: `Exploring indexed recursive lookahead branches across remaining ${(n - 1).toLocaleString()} tracks to reach ${targetCount.toLocaleString()} tracks.`,
    })

    const connWeight = isSubsetMode ? 0.04 : 0.08
    let milestoneCount = 0

    for (let step = 1; step < targetCount; step += 1) {
      const currentIdx = seq[seq.length - 1]
      const stepsRemaining = targetCount - step

      const candidates = state.queryTopNeighbors(
        currentIdx,
        6,
        connectivity,
        connWeight,
        6,
      )
      if (candidates.length === 0) break

      const immediateTop = candidates[0]
      let chosenIdx = immediateTop.idx
      let chosenDirect = immediateTop.direct

      if (stepsRemaining > 1 && candidates.length > 1) {
        const beamCount = Math.min(3, candidates.length)
        let bestTrajectoryScore = -1
        let bestCandPos = 0
        const trajectoryScores: number[] = []

        for (let b = 0; b < beamCount; b += 1) {
          const cand = candidates[b]
          state.visited[cand.idx] = 2
          const futureBest = state.queryTopNeighbors(
            cand.idx,
            1,
            null,
            0,
            4,
          )
          branchesExplored += 1
          state.visited[cand.idx] = 0

          const futureScore = futureBest.length > 0 ? futureBest[0].direct : 0
          const trajectory = cand.direct + 0.75 * futureScore
          trajectoryScores.push(trajectory)
          if (trajectory > bestTrajectoryScore) {
            bestTrajectoryScore = trajectory
            bestCandPos = b
          }
        }

        if (bestCandPos !== 0) {
          const picked = candidates[bestCandPos]
          chosenIdx = picked.idx
          chosenDirect = picked.direct
          seedBacktracks += 1
          totalBacktracksCount += 1

          if (seedLogs.length < 18) {
            const skippedTrack = tracks[immediateTop.idx]
            const chosenTrack = tracks[chosenIdx]
            seedLogs.push({
              phase: 'backtrack',
              badge: 'BACKTRACK',
              message: `Depth-2 pivot at slot #${step + 1}: bypassed "${skippedTrack.name}" (${skippedTrack.camelot}, ${immediateTop.direct}%) for "${chosenTrack.name}" (${chosenTrack.camelot} • ${chosenTrack.bpm} BPM).`,
              detail: `Lookahead prevented a harmonic bottleneck down the chain, improving 2-step trajectory from ${Math.round(trajectoryScores[0])} → ${Math.round(bestTrajectoryScore)} pts.`,
              scoreImpact: `${chosenDirect}% immediate`,
            })
          }
        }
      }

      state.markPermanentVisited(chosenIdx)
      seq.push(chosenIdx)
      directSum += chosenDirect

      if (milestoneCount < 6 && seedLogs.length < 18) {
        const prevTrack = tracks[currentIdx]
        const nextTrack = tracks[chosenIdx]
        if (step <= 3 || step % Math.max(4, Math.floor(targetCount / 6)) === 0) {
          const breakdown = computeCohesionScore(prevTrack, nextTrack)
          milestoneCount += 1
          seedLogs.push({
            phase: 'recursive',
            badge: 'RECURSIVE',
            message: `Slot #${step} → #${step + 1}: "${prevTrack.name}" → "${nextTrack.name}" (${breakdown.totalScore}% cohesion).`,
            detail: `${breakdown.harmonicLabel} • ${breakdown.bpmLabel}`,
            scoreImpact: `${breakdown.totalScore}% match`,
          })
        }
      }
    }

    const avg =
      targetCount <= 1 ? 100 : directSum / Math.max(1, targetCount - 1)

    return {
      seq,
      sum: directSum,
      avg,
      seedBacktracks,
      seedLogs,
    }
  }

  const seedResults = seedIndices.map((seedIdx) =>
    isLargeCrate
      ? runRecursiveSeedLarge(seedIdx)
      : runRecursiveSeedSmall(seedIdx),
  )
  seedResults.sort((a, b) => b.sum - a.sum)
  const winningSeed = seedResults[0]

  for (const entry of winningSeed.seedLogs) {
    addLog(entry.phase, entry.badge, entry.message, entry.detail, entry.scoreImpact)
  }

  if (seedResults.length > 1) {
    const bestOpener = tracks[winningSeed.seq[0]]
    const runnerUp = seedResults[1]
    const runnerOpener = tracks[runnerUp.seq[0]]
    addLog(
      'recursive',
      'RECURSIVE',
      `Evaluated ${seedResults.length} seed trajectories (${branchesExplored.toLocaleString()} recursive branches): selected "${bestOpener.name}" (${bestOpener.camelot}) at ${Math.round(winningSeed.avg)}% avg cohesion.`,
      `Outperformed runner-up opener "${runnerOpener.name}" (${runnerOpener.camelot}, ${Math.round(runnerUp.avg)}% avg) across ${targetCount} tracks.`,
      `${Math.round(winningSeed.avg)}% avg`,
    )
  }

  // =========================================================================
  // PHASE 3: ITERATIVE REFINEMENT PASSES (2-Opt, Relocations, Pool Swaps)
  // =========================================================================
  const currentSeq =
    winningSeed.sum >= baselineSum ? [...winningSeed.seq] : [...baselineSeq]
  const startMutableIdx = preferredOpenerLocked ? 1 : 0
  const L = currentSeq.length

  const computeSeqTotalSum = (seq: number[]): number => {
    let total = 0
    for (let i = 1; i < seq.length; i += 1) {
      total += getScore(seq[i - 1], seq[i])
    }
    return total
  }

  let currentTotalSum = computeSeqTotalSum(currentSeq)
  let iterativeImprovements = 0

  for (let pass = 1; pass <= 4; pass += 1) {
    let improvedInPass = false

    // 3A. 2-Opt Sub-Segment Reversal (window 2..10)
    let best2OptDelta = 0
    let best2OptI = -1
    let best2OptJ = -1

    for (let i = startMutableIdx; i < L - 2; i += 1) {
      const maxJ = Math.min(L - 1, i + 10)
      for (let j = i + 2; j <= maxJ; j += 1) {
        const beforeLeft =
          i > 0 ? getScore(currentSeq[i - 1], currentSeq[i]) : 0
        const beforeRight =
          j < L - 1 ? getScore(currentSeq[j], currentSeq[j + 1]) : 0
        const afterLeft =
          i > 0 ? getScore(currentSeq[i - 1], currentSeq[j]) : 0
        const afterRight =
          j < L - 1 ? getScore(currentSeq[i], currentSeq[j + 1]) : 0

        const delta = afterLeft + afterRight - (beforeLeft + beforeRight)
        if (delta > best2OptDelta) {
          best2OptDelta = delta
          best2OptI = i
          best2OptJ = j
        }
      }
    }

    if (best2OptDelta > 0 && best2OptI !== -1) {
      let lo = best2OptI
      let hi = best2OptJ
      while (lo < hi) {
        const tmp = currentSeq[lo]
        currentSeq[lo] = currentSeq[hi]
        currentSeq[hi] = tmp
        lo += 1
        hi -= 1
      }
      currentTotalSum += best2OptDelta
      iterativeImprovements += 1
      improvedInPass = true

      addLog(
        'iterate',
        'ITERATE',
        `Pass ${pass} (2-Opt Reversal): inverted segment #${best2OptI + 1}–#${best2OptJ + 1} around "${tracks[currentSeq[best2OptI]].name}" … "${tracks[currentSeq[best2OptJ]].name}".`,
        `Reconnected segment boundaries for a smoother harmonic & BPM bridge.`,
        `+${best2OptDelta} pts`,
      )
    }

    // 3B. Weakest-Link Single-Track Relocation
    const edgeList: Array<{ pos: number; score: number }> = []
    for (let i = startMutableIdx; i < L; i += 1) {
      const left = i > 0 ? getScore(currentSeq[i - 1], currentSeq[i]) : 100
      const right =
        i < L - 1 ? getScore(currentSeq[i], currentSeq[i + 1]) : 100
      edgeList.push({ pos: i, score: Math.min(left, right) })
    }
    edgeList.sort((a, b) => a.score - b.score)

    const candidatesToRelocate =
      L <= 160
        ? edgeList
        : L <= LARGE_CRATE_THRESHOLD
          ? edgeList.slice(0, 45)
          : edgeList.slice(0, 25)

    let positionsByCamelot: number[][] | null = null
    if (L > LARGE_CRATE_THRESHOLD) {
      positionsByCamelot = Array.from({ length: 24 }, () => [])
      for (let p = startMutableIdx; p < L; p += 1) {
        positionsByCamelot[features.camIdx[currentSeq[p]]].push(p)
      }
    }

    let bestRelocDelta = 0
    let bestFromPos = -1
    let bestInsertPos = -1

    for (const { pos: fromPos } of candidatesToRelocate) {
      const trackIdx = currentSeq[fromPos]
      const leftEdge =
        fromPos > 0 ? getScore(currentSeq[fromPos - 1], trackIdx) : 0
      const rightEdge =
        fromPos < L - 1 ? getScore(trackIdx, currentSeq[fromPos + 1]) : 0
      const joinedEdge =
        fromPos > 0 && fromPos < L - 1
          ? getScore(currentSeq[fromPos - 1], currentSeq[fromPos + 1])
          : 0
      const removalDelta = joinedEdge - (leftEdge + rightEdge)

      let targetPositions: number[] | null = null
      if (positionsByCamelot) {
        const compat = getCompatibleCamelotKeys(tracks[trackIdx].camelot)
        const compatIndices = [
          camelotToIndex(compat.exact),
          camelotToIndex(compat.relative),
          camelotToIndex(compat.fifthUp),
          camelotToIndex(compat.fifthDown),
        ]
        const gathered: number[] = []
        const seenPos = new Set<number>()
        for (const k of compatIndices) {
          const list = positionsByCamelot[k]
          const step = list.length > 40 ? Math.ceil(list.length / 40) : 1
          for (let idx = 0; idx < list.length && gathered.length < 160; idx += step) {
            const tp = list[idx]
            if (tp !== fromPos && !seenPos.has(tp)) {
              seenPos.add(tp)
              gathered.push(tp)
            }
          }
        }
        const loLocal = Math.max(startMutableIdx, fromPos - 10)
        const hiLocal = Math.min(L - 1, fromPos + 10)
        for (let tp = loLocal; tp <= hiLocal; tp += 1) {
          if (tp !== fromPos && !seenPos.has(tp)) {
            seenPos.add(tp)
            gathered.push(tp)
          }
        }
        targetPositions = gathered
      }

      const evalTarget = (targetPos: number) => {
        if (targetPos === fromPos) return
        const prevInShort =
          targetPos === 0
            ? -1
            : targetPos <= fromPos
              ? currentSeq[targetPos - 1]
              : currentSeq[targetPos]
        const nextInShort =
          targetPos === L - 1
            ? -1
            : targetPos < fromPos
              ? currentSeq[targetPos]
              : currentSeq[targetPos + 1]

        const brokenEdge =
          prevInShort !== -1 && nextInShort !== -1
            ? getScore(prevInShort, nextInShort)
            : 0
        const newLeft =
          prevInShort !== -1 ? getScore(prevInShort, trackIdx) : 0
        const newRight =
          nextInShort !== -1 ? getScore(trackIdx, nextInShort) : 0

        const insertDelta = newLeft + newRight - brokenEdge
        const netDelta = removalDelta + insertDelta

        if (netDelta > bestRelocDelta) {
          bestRelocDelta = netDelta
          bestFromPos = fromPos
          bestInsertPos = targetPos
        }
      }

      if (targetPositions) {
        for (let t = 0; t < targetPositions.length; t += 1) {
          evalTarget(targetPositions[t])
        }
      } else {
        for (let targetPos = startMutableIdx; targetPos < L; targetPos += 1) {
          evalTarget(targetPos)
        }
      }
    }

    if (bestRelocDelta > 0 && bestFromPos !== -1) {
      const [moved] = currentSeq.splice(bestFromPos, 1)
      currentSeq.splice(bestInsertPos, 0, moved)
      currentTotalSum += bestRelocDelta
      iterativeImprovements += 1
      improvedInPass = true

      addLog(
        'iterate',
        'ITERATE',
        `Pass ${pass} (Relocation): moved "${tracks[moved].name}" (${tracks[moved].camelot} • ${tracks[moved].bpm} BPM) from #${bestFromPos + 1} → #${bestInsertPos + 1}.`,
        `Eliminated a transition bottleneck and tightened harmonic continuity.`,
        `+${bestRelocDelta} pts`,
      )
    }

    // 3C. Subset Pool Swap Upgrades (when targetCount < tracks.length)
    if (isSubsetMode) {
      const posScores: Array<{ pos: number; localSum: number }> = []
      for (let pos = startMutableIdx; pos < L; pos += 1) {
        const left = pos > 0 ? getScore(currentSeq[pos - 1], currentSeq[pos]) : 100
        const right =
          pos < L - 1 ? getScore(currentSeq[pos], currentSeq[pos + 1]) : 100
        posScores.push({ pos, localSum: left + right })
      }
      posScores.sort((a, b) => a.localSum - b.localSum)

      const targetPositions = L <= 80 ? posScores : posScores.slice(0, 30)

      let bestSwapDelta = 0
      let bestSwapPos = -1
      let bestPoolIdx = -1

      if (!isLargeCrate) {
        const inSeq = new Uint8Array(n)
        for (const idx of currentSeq) inSeq[idx] = 1

        const pool: number[] = []
        for (let i = 0; i < n; i += 1) {
          if (!inSeq[i]) pool.push(i)
        }

        for (const { pos } of targetPositions) {
          const oldIdx = currentSeq[pos]
          const oldEdges =
            (pos > 0 ? getScore(currentSeq[pos - 1], oldIdx) : 0) +
            (pos < L - 1 ? getScore(oldIdx, currentSeq[pos + 1]) : 0)

          for (const candIdx of pool) {
            const newEdges =
              (pos > 0 ? getScore(currentSeq[pos - 1], candIdx) : 0) +
              (pos < L - 1 ? getScore(candIdx, currentSeq[pos + 1]) : 0)
            const delta = newEdges - oldEdges
            if (delta > bestSwapDelta) {
              bestSwapDelta = delta
              bestSwapPos = pos
              bestPoolIdx = candIdx
            }
          }
        }
      } else {
        const poolState = new BucketCursorState(spatialIndex!)
        for (let i = 0; i < currentSeq.length; i += 1) {
          poolState.markPermanentVisited(currentSeq[i])
        }

        for (const { pos } of targetPositions) {
          const oldIdx = currentSeq[pos]
          const oldEdges =
            (pos > 0 ? getScore(currentSeq[pos - 1], oldIdx) : 0) +
            (pos < L - 1 ? getScore(oldIdx, currentSeq[pos + 1]) : 0)

          const candSet = new Set<number>()
          if (pos > 0) {
            const leftCands = poolState.queryTopNeighbors(
              currentSeq[pos - 1],
              10,
              null,
              0,
              6,
            )
            for (const c of leftCands) candSet.add(c.idx)
          }
          if (pos < L - 1) {
            const rightCands = poolState.queryTopNeighbors(
              currentSeq[pos + 1],
              10,
              null,
              0,
              6,
            )
            for (const c of rightCands) candSet.add(c.idx)
          }

          for (const candIdx of candSet) {
            const newEdges =
              (pos > 0 ? getScore(currentSeq[pos - 1], candIdx) : 0) +
              (pos < L - 1 ? getScore(candIdx, currentSeq[pos + 1]) : 0)
            const delta = newEdges - oldEdges
            if (delta > bestSwapDelta) {
              bestSwapDelta = delta
              bestSwapPos = pos
              bestPoolIdx = candIdx
            }
          }
        }
      }

      if (bestSwapDelta > 0 && bestSwapPos !== -1 && bestPoolIdx !== -1) {
        const swappedOut = currentSeq[bestSwapPos]
        currentSeq[bestSwapPos] = bestPoolIdx
        currentTotalSum += bestSwapDelta
        iterativeImprovements += 1
        improvedInPass = true

        addLog(
          'iterate',
          'ITERATE',
          `Pass ${pass} (Pool Upgrade): swapped out "${tracks[swappedOut].name}" (${tracks[swappedOut].camelot}) at #${bestSwapPos + 1} for "${tracks[bestPoolIdx].name}" (${tracks[bestPoolIdx].camelot} • ${tracks[bestPoolIdx].bpm} BPM).`,
          `Upgraded subset bridge using an unselected track from the crate.`,
          `+${bestSwapDelta} pts`,
        )
      }
    }

    if (!improvedInPass) {
      break
    }
  }

  if (iterativeImprovements === 0) {
    addLog(
      'iterate',
      'ITERATE',
      `Iterative 2-Opt & relocation passes verified local optimality across all ${Math.max(0, L - 1)} transitions (0 clashes left to mend).`,
      `Recursive lookahead already found a locally optimal chain.`,
    )
  }

  // =========================================================================
  // PHASE 4: FINALIZATION
  // =========================================================================
  const orderedTracks = currentSeq.map((idx) => tracks[idx])
  const evaluated = evaluateTrackSequence(orderedTracks, tracks)
  const totalDurationMs = orderedTracks.reduce((acc, t) => acc + t.durationMs, 0)
  const opener = orderedTracks[0]
  const closer = orderedTracks[orderedTracks.length - 1]
  const deltaVsBaseline = evaluated.avgCohesion - baselineCohesion

  addLog(
    'complete',
    'LOCKED',
    `Sequenced ${orderedTracks.length} tracks (${formatDuration(totalDurationMs)}): "${opener.name}" (${opener.camelot}, ${opener.bpm} BPM) → "${closer.name}" (${closer.camelot}, ${closer.bpm} BPM).`,
    `Final avg transition cohesion: ${evaluated.avgCohesion}% (${
      deltaVsBaseline >= 0 ? `+${deltaVsBaseline}%` : `${deltaVsBaseline}%`
    } vs greedy baseline ${baselineCohesion}%), min transition ${evaluated.minCohesion}%, max ${evaluated.maxCohesion}%.`,
    `${evaluated.avgCohesion}% avg`,
  )

  return {
    ...evaluated,
    baselineCohesion,
    branchesExplored,
    backtracksCount: totalBacktracksCount,
    iterativeImprovements,
    narrationLogs: logs,
  }
}
