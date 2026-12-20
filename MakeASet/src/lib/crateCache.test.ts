// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { afterEach, describe, expect, it } from 'vitest'
import type { AnalyzedCrate, AnalyzedTrack } from '../types/spotify'
import {
  CRATE_CACHE_TTL_MS,
  TRACK_FEATURES_CACHE_TTL_MS,
  buildCrateCacheKey,
  clearCachedCrates,
  formatCrateSyncAge,
  getActiveCachedCrate,
  getCachedAnalyzedCrate,
  getCachedTrackFeatures,
  setCachedAnalyzedCrate,
  setCachedTrackFeatures,
  updateActiveCacheMeta,
} from './crateCache'

function makeTrack(
  id: string,
  featureSource: AnalyzedTrack['featureSource'] = 'spotify',
): AnalyzedTrack {
  return {
    id,
    uri: `spotify:track:${id}`,
    name: `Track ${id}`,
    artists: ['Artist'],
    artistNames: 'Artist',
    albumName: 'Album',
    albumId: 'alb1',
    albumArtUrl: null,
    durationMs: 210000,
    popularity: 70,
    externalUrl: null,
    previewUrl: null,
    isrc: null,
    bpm: 124,
    camelot: '8A',
    musicalKey: 'Am',
    pitchClass: 9,
    mode: 0,
    energy: 0.8,
    danceability: 0.75,
    valence: 0.55,
    featureSource,
    sources: ['liked'],
  }
}

function makeCrate(overrides: Partial<AnalyzedCrate> = {}): AnalyzedCrate {
  return {
    user: { id: 'user1', display_name: 'DJ Test' },
    sourceMode: 'liked',
    playlistMeta: null,
    tracks: [makeTrack('t1', 'spotify'), makeTrack('t2', 'estimated')],
    likedCount: 2,
    playlistCount: 0,
    isDemo: false,
    analyzedAt: new Date().toISOString(),
    featureSummary: {
      spotify: 1,
      reccobeats: 0,
      estimated: 1,
      curated: 0,
      manual: 0,
    },
    ...overrides,
  }
}

describe('crateCache', () => {
  afterEach(async () => {
    await clearCachedCrates()
  })

  it('uses 24-hour TTLs for both crates and track features', () => {
    expect(CRATE_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000)
    expect(TRACK_FEATURES_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000)
  })

  it('builds deterministic cache keys for liked, playlist, and both modes', () => {
    expect(buildCrateCacheKey('liked')).toBe('liked')
    expect(
      buildCrateCacheKey(
        'playlist',
        'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc',
      ),
    ).toBe('playlist:37i9dQZF1DXcBWIGoYBM5M')
    expect(
      buildCrateCacheKey('both', 'spotify:playlist:abc123def456ghi789jk'),
    ).toBe('both:abc123def456ghi789jk')
  })

  it('caches and restores real crates, active session metadata, and track features, and clears all on clearCachedCrates', async () => {
    expect(await getCachedAnalyzedCrate('liked')).toBeNull()
    expect(await getActiveCachedCrate()).toBeNull()

    const realCrate = makeCrate()
    await setCachedAnalyzedCrate(realCrate, {
      buildMode: 'song',
      playlistUrl: '',
      maxTracks: 15,
    })

    const cached = await getCachedAnalyzedCrate('liked')
    expect(cached).not.toBeNull()
    expect(cached?.tracks).toHaveLength(2)

    const active = await getActiveCachedCrate()
    expect(active).not.toBeNull()
    expect(active?.buildMode).toBe('song')
    expect(active?.maxTracks).toBe(15)
    expect(active?.crate.user.id).toBe('user1')

    await updateActiveCacheMeta({ buildMode: 'auto', maxTracks: 30 })
    const updatedActive = await getActiveCachedCrate()
    expect(updatedActive?.buildMode).toBe('auto')
    expect(updatedActive?.maxTracks).toBe(30)

    // Cacheable track features (spotify/reccobeats/manual) are stored; estimated are not
    const featMap = await getCachedTrackFeatures(['t1', 't2'])
    expect(featMap.t1).toBeDefined()
    expect(featMap.t1.source).toBe('spotify')
    expect(featMap.t2).toBeUndefined()

    await clearCachedCrates()
    expect(await getCachedAnalyzedCrate('liked')).toBeNull()
    expect(await getActiveCachedCrate()).toBeNull()
    expect(await getCachedTrackFeatures(['t1'])).toEqual({})
  })

  it('never caches demo crates', async () => {
    const demoCrate = makeCrate({ isDemo: true })
    await setCachedAnalyzedCrate(demoCrate, { buildMode: 'manual' })
    expect(await getCachedAnalyzedCrate('liked')).toBeNull()
    expect(await getActiveCachedCrate()).toBeNull()
  })

  it('expires crates and track features when TTL has elapsed', async () => {
    const realCrate = makeCrate()
    await setCachedAnalyzedCrate(realCrate, { ttlMs: -1000 })
    expect(await getCachedAnalyzedCrate('liked')).toBeNull()
    expect(await getActiveCachedCrate()).toBeNull()

    await setCachedTrackFeatures(
      [
        {
          trackId: 't_exp',
          feat: {
            id: 't_exp',
            tempo: 120,
            key: 5,
            mode: 1,
            energy: 0.7,
            danceability: 0.7,
            valence: 0.5,
          },
          source: 'reccobeats',
        },
      ],
      -1000,
    )
    expect(await getCachedTrackFeatures(['t_exp'])).toEqual({})
  })

  it('formats crate sync age cleanly', () => {
    const now = Date.now()
    expect(formatCrateSyncAge(new Date(now).toISOString())).toBe(
      'Synced just now • 24h cache',
    )
    expect(formatCrateSyncAge(new Date(now - 12 * 60000).toISOString())).toBe(
      'Synced 12m ago • 24h cache',
    )
    expect(
      formatCrateSyncAge(new Date(now - 3 * 3600 * 1000).toISOString()),
    ).toBe('Synced 3h ago • 24h cache')
    expect(formatCrateSyncAge('invalid')).toBe('')
  })
})
