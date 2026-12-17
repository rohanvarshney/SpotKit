// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import {
  DEMO_ARTWORK_ALBUMS,
  SPOTKIT_DEMO_ALBUMS,
  SPOTKIT_DEMO_CATALOG_VERSION,
  SPOTKIT_DEMO_CRATE_TRACKS,
  SPOTKIT_DEMO_LIKED_TRACK_COUNT,
  SPOTKIT_DEMO_PLAYLIST_PRESETS,
  buildSharedDemoCrate,
  buildSharedDemoTracksForMode,
  createCoverSvg,
  type SharedDemoPlaylistPreset,
} from '../../../shared/spotkitDemoCatalog'
import {
  camelotToPitchAndMode,
  parsePlaylistId,
  parseTrackId,
} from '../lib/camelotEngine'
import type { AnalyzedCrate, AnalyzedTrack, SourceMode } from '../types/spotify'

export type DemoPlaylistPreset = SharedDemoPlaylistPreset

export {
  DEMO_ARTWORK_ALBUMS,
  SPOTKIT_DEMO_ALBUMS,
  SPOTKIT_DEMO_CATALOG_VERSION,
  SPOTKIT_DEMO_CRATE_TRACKS,
  createCoverSvg,
}

export const DEMO_PLAYLIST_PRESETS: DemoPlaylistPreset[] =
  SPOTKIT_DEMO_PLAYLIST_PRESETS

export const DEMO_SAMPLE_PLAYLIST_URL = DEMO_PLAYLIST_PRESETS[0].url
export const DEMO_LIKED_TRACK_COUNT = SPOTKIT_DEMO_LIKED_TRACK_COUNT

const CRATE_DEPS = {
  parsePlaylistId,
  camelotToPitchAndMode,
}

export function buildDemoTracksForMode(
  sourceMode: SourceMode,
  playlistUrl?: string,
): AnalyzedTrack[] {
  return buildSharedDemoTracksForMode(CRATE_DEPS, sourceMode, playlistUrl)
}

export function buildDemoCrate(
  sourceMode: SourceMode,
  playlistUrl?: string,
): AnalyzedCrate {
  return buildSharedDemoCrate(CRATE_DEPS, sourceMode, playlistUrl)
}

export interface DemoAnchorTrackPreset {
  id: string
  label: string
  shortLabel: string
  url: string
}

export const DEMO_ANCHOR_TRACK_PRESETS: DemoAnchorTrackPreset[] = [
  {
    id: 'demo_t01',
    label: 'RÜFÜS DU SOL — Innerbloom (8A • 122 BPM)',
    shortLabel: 'Innerbloom (8A • 122)',
    url: 'https://open.spotify.com/track/demo_t01',
  },
  {
    id: 'demo_t04',
    label: 'Disclosure — Latch ft. Sam Smith (9A • 122 BPM)',
    shortLabel: 'Latch (9A • 122)',
    url: 'https://open.spotify.com/track/demo_t04',
  },
  {
    id: 'demo_t03',
    label: 'Ben Böhmer — Begin Again (7A • 120 BPM)',
    shortLabel: 'Begin Again (7A • 120)',
    url: 'https://open.spotify.com/track/demo_t03',
  },
  {
    id: 'demo_t111',
    label: "Oasis — Don't Look Back in Anger (8B • 82 BPM)",
    shortLabel: "Don't Look Back in Anger (8B • 82)",
    url: 'https://open.spotify.com/track/demo_t111',
  },
]

export function resolveDemoAnchorTrack(
  rawInput: string,
  crateTracks: AnalyzedTrack[],
): AnalyzedTrack | null {
  const trimmed = rawInput.trim()
  if (!trimmed) return null

  const allTracks = buildDemoTracksForMode('both')
  const combined = [...crateTracks, ...allTracks]

  const demoIdMatch = trimmed.match(/(demo_t\d+)/i)
  if (demoIdMatch) {
    const found = combined.find((t) => t.id === demoIdMatch[1])
    if (found) return found
  }

  const parsedId = parseTrackId(trimmed)
  if (parsedId) {
    const direct = combined.find((t) => t.id === parsedId)
    if (direct) return direct

    if (allTracks.length > 0) {
      let hash = 0
      for (let i = 0; i < parsedId.length; i += 1) {
        hash = (hash * 31 + parsedId.charCodeAt(i)) >>> 0
      }
      return allTracks[hash % allTracks.length]
    }
  }

  return null
}
