// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { computeCohesionScore } from './camelotEngine'
import type { AnalyzedTrack, CohesionBreakdown } from '../types/spotify'

export interface MashupAnalysis {
  trackA: AnalyzedTrack
  trackB: AnalyzedTrack
  cohesion: CohesionBreakdown
  verdictTitle: string
  verdictSummary: string
  harmonicExplanation: string
  bpmExplanation: string
  energyExplanation: string
  djTip: string
  targetBpm: number
  effectiveBpmA: number
  effectiveBpmB: number
  halfDoubleRelation: 'none' | 'a_doubled' | 'b_doubled'
  pitchAdjustAPct: number
  pitchAdjustBPct: number
  semitoneShiftHint: string | null
}

function formatSignedPct(pct: number): string {
  if (Math.abs(pct) < 0.05) return '0.0%'
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`
}

function slugifyPart(text: string): string {
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return clean.slice(0, 32) || 'track'
}

export function analyzeMashupPair(
  trackA: AnalyzedTrack,
  trackB: AnalyzedTrack,
): MashupAnalysis {
  const cohesion = computeCohesionScore(trackA, trackB)

  let halfDoubleRelation: 'none' | 'a_doubled' | 'b_doubled' = 'none'
  let effectiveBpmA = trackA.bpm
  let effectiveBpmB = trackB.bpm

  if (cohesion.usedHalfDoubleTime) {
    const diffBDoubled = Math.abs(trackA.bpm - trackB.bpm * 2)
    const diffADoubled = Math.abs(trackA.bpm * 2 - trackB.bpm)
    if (diffBDoubled <= diffADoubled) {
      halfDoubleRelation = 'b_doubled'
      effectiveBpmA = trackA.bpm
      effectiveBpmB = trackB.bpm * 2
    } else {
      halfDoubleRelation = 'a_doubled'
      effectiveBpmA = trackA.bpm * 2
      effectiveBpmB = trackB.bpm
    }
  }

  const targetBpm = Math.round((effectiveBpmA + effectiveBpmB) / 2)
  const pitchAdjustAPct = Number(
    (((targetBpm - effectiveBpmA) / Math.max(1, effectiveBpmA)) * 100).toFixed(1),
  )
  const pitchAdjustBPct = Number(
    (((targetBpm - effectiveBpmB) / Math.max(1, effectiveBpmB)) * 100).toFixed(1),
  )

  let semitoneShiftHint: string | null = null
  if (cohesion.wheelDistance >= 2 && cohesion.sameMode) {
    const raw = (trackA.pitchClass - trackB.pitchClass + 12) % 12
    const delta = raw > 6 ? raw - 12 : raw
    if (Math.abs(delta) >= 1 && Math.abs(delta) <= 3) {
      semitoneShiftHint = `Tip: Pitch-shift Track B by ${delta > 0 ? '+' : ''}${delta} semitone${Math.abs(delta) === 1 ? '' : 's'} to lock directly into ${trackA.camelot} (${trackA.musicalKey}).`
    }
  }

  // Harmonic explanation
  let harmonicExplanation: string
  if (cohesion.wheelDistance === 0 && cohesion.sameMode) {
    harmonicExplanation = `Exact Camelot lock on ${trackA.camelot} (${trackA.musicalKey}) — zero harmonic friction, so vocals and melodies can layer right on top of each other.`
  } else if (cohesion.wheelDistance === 0 && !cohesion.sameMode) {
    harmonicExplanation = `Relative major/minor pair (${trackA.camelot} ${trackA.musicalKey} ↔ ${trackB.camelot} ${trackB.musicalKey}) — both tracks share the exact same notes, giving an effortless emotional lift or mood shift.`
  } else if (cohesion.wheelDistance === 1 && cohesion.sameMode) {
    harmonicExplanation = `Adjacent fifth on the Camelot Wheel (${trackA.camelot} → ${trackB.camelot}) — one accidental apart, keeping basslines and vocal phrases harmonically smooth.`
  } else if (cohesion.wheelDistance === 1 && !cohesion.sameMode) {
    harmonicExplanation = `Diagonal Camelot step (${trackA.camelot} → ${trackB.camelot}) — blends cleanly on percussive intros/outros while shifting harmonic color.`
  } else if (cohesion.wheelDistance === 2 && cohesion.sameMode) {
    harmonicExplanation = `Two-step Camelot energy boost (${trackA.camelot} → ${trackB.camelot}) — works best when layering vocals over stripped-back drums or a short EQ swap.`
  } else if (cohesion.wheelDistance === 5 && cohesion.sameMode) {
    harmonicExplanation = `Modal lift (${trackA.camelot} → ${trackB.camelot}) — a bold +7 semitone harmonic jump that creates dramatic peak-hour tension.`
  } else {
    harmonicExplanation = `Wide Camelot distance (${trackA.camelot} ${trackA.musicalKey} vs. ${trackB.camelot} ${trackB.musicalKey}) — isolate drums/acapella or use a filter sweep to avoid melodic clashes.`
  }

  // BPM explanation
  let bpmExplanation: string
  if (cohesion.effectiveBpmDiff === 0 && halfDoubleRelation === 'none') {
    bpmExplanation = `Exact ${trackA.bpm} BPM match — beatgrids lock natively with zero tempo stretching.`
  } else if (halfDoubleRelation === 'b_doubled') {
    bpmExplanation = `Half/double-time lock: ${trackA.bpm} BPM pairs with ${trackB.bpm} BPM (2× = ${effectiveBpmB} BPM), syncing cleanly around ${targetBpm} BPM (${formatSignedPct(pitchAdjustAPct)} / ${formatSignedPct(pitchAdjustBPct)}).`
  } else if (halfDoubleRelation === 'a_doubled') {
    bpmExplanation = `Half/double-time lock: ${trackA.bpm} BPM (2× = ${effectiveBpmA} BPM) pairs with ${trackB.bpm} BPM, syncing cleanly around ${targetBpm} BPM (${formatSignedPct(pitchAdjustAPct)} / ${formatSignedPct(pitchAdjustBPct)}).`
  } else if (cohesion.effectiveBpmDiff <= 3) {
    bpmExplanation = `Tight ${cohesion.effectiveBpmDiff} BPM spread (${trackA.bpm} vs. ${trackB.bpm} BPM) — meet at ${targetBpm} BPM with minimal pitch bend (${formatSignedPct(pitchAdjustAPct)} / ${formatSignedPct(pitchAdjustBPct)}).`
  } else if (cohesion.effectiveBpmDiff <= 8) {
    bpmExplanation = `Moderate ${cohesion.effectiveBpmDiff} BPM gap (${trackA.bpm} vs. ${trackB.bpm} BPM) — lock key/master tempo at ${targetBpm} BPM (${formatSignedPct(pitchAdjustAPct)} / ${formatSignedPct(pitchAdjustBPct)}).`
  } else {
    bpmExplanation = `Large ${cohesion.effectiveBpmDiff} BPM gap (${trackA.bpm} vs. ${trackB.bpm} BPM) — use a breakdown, echo-out, or loop transition rather than a full beatmatched blend.`
  }

  // Energy explanation
  const energyA = Math.round(trackA.energy * 100)
  const energyB = Math.round(trackB.energy * 100)
  const energyGap = Math.abs(energyA - energyB)
  let energyExplanation: string
  if (energyGap <= 12) {
    energyExplanation = `Matched energy profile (${energyA}% vs. ${energyB}%) keeps dancefloor momentum steady.`
  } else if (energyB > energyA) {
    energyExplanation = `Energy lift (+${energyGap}% from ${energyA}% to ${energyB}%) — ideal for building into a higher-intensity drop.`
  } else {
    energyExplanation = `Energy cool-down (-${energyGap}% from ${energyA}% to ${energyB}%) — great for pulling back into a deeper vocal pocket.`
  }

  // Verdict & DJ tip
  let verdictTitle: string
  let verdictSummary: string
  let djTip: string

  if (cohesion.tier === 'perfect') {
    verdictTitle = 'Prime Mashup Lock'
    verdictSummary = `${trackA.name} × ${trackB.name} is an elite ${cohesion.totalScore}% mashup pairing with tight harmonic alignment and natural tempo sync.`
    djTip = `Sync both decks to ${targetBpm} BPM with Key Lock on, swap the low-end EQ on the drop, and layer the vocal over the instrumental groove.`
  } else if (cohesion.tier === 'great') {
    verdictTitle = 'Smooth Blend Candidate'
    verdictSummary = `${trackA.name} × ${trackB.name} scores ${cohesion.totalScore}% — strong harmonic compatibility with an easy tempo lock around ${targetBpm} BPM.`
    djTip = `Set master tempo to ${targetBpm} BPM, bring Track B in on a 16-bar phrase, and trim competing mids during the vocal overlap.`
  } else if (cohesion.tier === 'good') {
    verdictTitle = 'Compatible Creative Mashup'
    verdictSummary = `${trackA.name} × ${trackB.name} scores ${cohesion.totalScore}% — solid musical synergy that shines with clean EQ phrasing.`
    djTip = `Loop an 8-bar drum section on Track A at ${targetBpm} BPM before bringing Track B's lead or vocal in cleanly.`
  } else if (cohesion.tier === 'moderate') {
    verdictTitle = 'Bridge / Acapella Mashup'
    verdictSummary = `${trackA.name} × ${trackB.name} scores ${cohesion.totalScore}% — requires intentional phrasing or stem isolation to bridge key/tempo.`
    djTip = `Use stems or high-pass filter out Track B's bassline at ${targetBpm} BPM so the rhythm carries cleanly without harmonic mud.`
  } else {
    verdictTitle = 'High-Contrast Jump'
    verdictSummary = `${trackA.name} × ${trackB.name} scores ${cohesion.totalScore}% — contrasting keys and/or tempos make this a hard cut rather than a long blend.`
    djTip = `Avoid overlapping melodies; use a 1-bar echo freeze or drum-only stem cut to switch cleanly between tracks.`
  }

  return {
    trackA,
    trackB,
    cohesion,
    verdictTitle,
    verdictSummary,
    harmonicExplanation,
    bpmExplanation,
    energyExplanation,
    djTip,
    targetBpm,
    effectiveBpmA,
    effectiveBpmB,
    halfDoubleRelation,
    pitchAdjustAPct,
    pitchAdjustBPct,
    semitoneShiftHint,
  }
}

export function formatMashupClipboardText(analysis: MashupAnalysis): string {
  const { trackA, trackB, cohesion } = analysis
  const lines = [
    `SpotKit MakeASet — Mashup Match (${cohesion.totalScore}% • ${analysis.verdictTitle})`,
    `Track A: ${trackA.artistNames} - ${trackA.name} [${trackA.camelot} (${trackA.musicalKey}) • ${trackA.bpm} BPM]`,
    `Track B: ${trackB.artistNames} - ${trackB.name} [${trackB.camelot} (${trackB.musicalKey}) • ${trackB.bpm} BPM]`,
    `Target Sync: ${analysis.targetBpm} BPM (A: ${formatSignedPct(analysis.pitchAdjustAPct)}, B: ${formatSignedPct(analysis.pitchAdjustBPct)})`,
    `Harmonic: ${analysis.harmonicExplanation}`,
    `BPM: ${analysis.bpmExplanation}`,
    `DJ Tip: ${analysis.djTip}`,
  ]
  if (analysis.semitoneShiftHint) {
    lines.push(analysis.semitoneShiftHint)
  }
  return lines.join('\n')
}

export function buildMashupFilename(
  trackA: AnalyzedTrack,
  trackB: AnalyzedTrack,
): string {
  return `makeaset-mashup-${slugifyPart(trackA.name)}-x-${slugifyPart(trackB.name)}.png`
}
