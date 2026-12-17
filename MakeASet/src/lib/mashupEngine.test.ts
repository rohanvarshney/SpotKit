// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { describe, expect, it } from 'vitest'
import { camelotToPitchAndMode, parseTrackId } from './camelotEngine'
import {
  analyzeMashupPair,
  buildMashupFilename,
  formatMashupClipboardText,
} from './mashupEngine'
import type { AnalyzedTrack, CamelotCode } from '../types/spotify'

function makeTrack(
  id: string,
  name: string,
  camelot: CamelotCode,
  bpm: number,
  energy = 0.75,
): AnalyzedTrack {
  const cam = camelotToPitchAndMode(camelot)
  return {
    id,
    uri: `spotify:track:${id}`,
    name,
    artists: [`Artist ${id}`],
    artistNames: `Artist ${id}`,
    albumName: 'Test Album',
    albumId: 'alb1',
    albumArtUrl: null,
    durationMs: 210000,
    popularity: 75,
    externalUrl: null,
    previewUrl: null,
    isrc: null,
    bpm,
    camelot,
    musicalKey: cam.musicalKey,
    pitchClass: cam.pitchClass,
    mode: cam.mode,
    energy,
    danceability: 0.75,
    valence: 0.55,
    featureSource: 'curated',
    sources: ['liked'],
  }
}

describe('mashupEngine & parseTrackId', () => {
  it('parses Spotify track URLs, intl URLs, URIs, and raw 22-char IDs', () => {
    expect(
      parseTrackId(
        'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=xyz123',
      ),
    ).toBe('4uLU6hMCjMI75M1A2tKUQC')
    expect(
      parseTrackId(
        'https://open.spotify.com/intl-en/track/4uLU6hMCjMI75M1A2tKUQC',
      ),
    ).toBe('4uLU6hMCjMI75M1A2tKUQC')
    expect(parseTrackId('spotify:track:4uLU6hMCjMI75M1A2tKUQC')).toBe(
      '4uLU6hMCjMI75M1A2tKUQC',
    )
    expect(parseTrackId('4uLU6hMCjMI75M1A2tKUQC')).toBe(
      '4uLU6hMCjMI75M1A2tKUQC',
    )
    expect(
      parseTrackId('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'),
    ).toBeNull()
    expect(parseTrackId('not-a-track')).toBeNull()
  })

  it('scores exact key and BPM lock at 100 with zero pitch adjustment', () => {
    const a = makeTrack('t1', 'Midnight Groove', '8A', 124, 0.78)
    const b = makeTrack('t2', 'Sunrise Echo', '8A', 124, 0.76)

    const result = analyzeMashupPair(a, b)
    expect(result.cohesion.totalScore).toBe(100)
    expect(result.cohesion.tier).toBe('perfect')
    expect(result.targetBpm).toBe(124)
    expect(result.pitchAdjustAPct).toBe(0)
    expect(result.pitchAdjustBPct).toBe(0)
    expect(result.halfDoubleRelation).toBe('none')
    expect(result.semitoneShiftHint).toBeNull()
    expect(result.harmonicExplanation).toContain('Exact Camelot lock')
  })

  it('explains relative major/minor and +-1 fifth relationships', () => {
    const a = makeTrack('t1', 'Track A', '8A', 124)
    const bRel = makeTrack('t2', 'Track B Rel', '8B', 124)
    const bFifth = makeTrack('t3', 'Track B Fifth', '9A', 125)

    const relResult = analyzeMashupPair(a, bRel)
    expect(relResult.harmonicExplanation).toContain('Relative major/minor')

    const fifthResult = analyzeMashupPair(a, bFifth)
    expect(fifthResult.harmonicExplanation).toContain('Adjacent fifth')
  })

  it('detects half/double-time BPM locks and computes effective target BPM', () => {
    const a = makeTrack('t1', 'House Cut', '8A', 128, 0.8)
    const b = makeTrack('t2', 'Halftime Vocal', '8A', 64, 0.74)

    const result = analyzeMashupPair(a, b)
    expect(result.cohesion.usedHalfDoubleTime).toBe(true)
    expect(result.halfDoubleRelation).toBe('b_doubled')
    expect(result.effectiveBpmA).toBe(128)
    expect(result.effectiveBpmB).toBe(128)
    expect(result.targetBpm).toBe(128)
    expect(result.bpmExplanation).toContain('Half/double-time lock')
  })

  it('provides a semitone shift hint when same-mode tracks are 1-3 semitones apart', () => {
    // 8A = A minor (pitchClass 9), 3A = Bb minor (pitchClass 10) -> wheelDistance 5, +1/-1 semitone
    const a = makeTrack('t1', 'A Minor Track', '8A', 124)
    const b = makeTrack('t2', 'Bb Minor Track', '3A', 124)

    const result = analyzeMashupPair(a, b)
    expect(result.semitoneShiftHint).not.toBeNull()
    expect(result.semitoneShiftHint).toContain('semitone')
  })

  it('formats clipboard text and PNG filename cleanly', () => {
    const a = makeTrack('t1', 'One More Time!', '11B', 123)
    const b = makeTrack('t2', 'Midnight City', '12B', 125)
    const analysis = analyzeMashupPair(a, b)

    const text = formatMashupClipboardText(analysis)
    expect(text).toContain('Mashup Match')
    expect(text).toContain('One More Time!')
    expect(text).toContain('Midnight City')

    const filename = buildMashupFilename(a, b)
    expect(filename).toBe('makeaset-mashup-one-more-time-x-midnight-city.png')
  })
})
