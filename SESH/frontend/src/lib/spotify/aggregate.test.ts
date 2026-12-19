// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { describe, expect, it } from 'vitest'
import type { MusicStream, SpotifyExtendedStreamingRow } from './types'
import {
  normalizeMusicStream,
  normalizeNonMusicStream,
  normalizePlatform,
  summarizeStreams,
} from './aggregate'
import { getDemoArtworkForEntity, getDemoSummary } from '../../mocks/demoData'

function makeStream(overrides: Partial<MusicStream> & { tsMs: number; msPlayed: number }): MusicStream {
  return {
    trackUri: 'spotify:track:t1',
    trackName: 'Song 1',
    albumArtistName: 'Artist 1',
    albumName: 'Album 1',
    skipped: false,
    completed: true,
    shuffle: false,
    offline: false,
    incognito: false,
    platformRaw: 'ios',
    platformCategory: 'ios',
    country: 'US',
    reasonStart: 'trackdone',
    reasonEnd: 'trackdone',
    ...overrides,
  }
}

describe('normalizeMusicStream', () => {
  it('keeps valid music rows and extracts rich playback metadata', () => {
    const row: SpotifyExtendedStreamingRow = {
      ts: '2019-02-04T03:54:56Z',
      ms_played: 245639,
      platform: 'iOS 15.2.1 (iPhone14,3)',
      conn_country: 'us',
      spotify_track_uri: 'spotify:track:abc',
      master_metadata_track_name: 'Hurt Feelings',
      master_metadata_album_artist_name: 'Mac Miller',
      master_metadata_album_album_name: 'Swimming',
      reason_start: 'clickrow',
      reason_end: 'trackdone',
      shuffle: true,
      skipped: false,
      offline: false,
      incognito_mode: false,
    }

    const s = normalizeMusicStream(row)
    expect(s).not.toBeNull()
    expect(s?.trackUri).toBe('spotify:track:abc')
    expect(s?.albumArtistName).toBe('Mac Miller')
    expect(s?.platformCategory).toBe('ios')
    expect(s?.country).toBe('US')
    expect(s?.completed).toBe(true)
    expect(s?.shuffle).toBe(true)
  })

  it('filters out episode rows even if other fields exist', () => {
    const row: SpotifyExtendedStreamingRow = {
      ts: '2017-07-05T16:39:59Z',
      ms_played: 7118,
      spotify_track_uri: 'spotify:track:abc',
      master_metadata_track_name: 'Fake',
      master_metadata_album_artist_name: 'Artist',
      master_metadata_album_album_name: 'Album',
      episode_name: 'The Rundown',
      spotify_episode_uri: 'spotify:episode:123',
    }

    expect(normalizeMusicStream(row)).toBeNull()
  })
})

describe('normalizePlatform & normalizeNonMusicStream', () => {
  it('classifies partner speakers, TVs, macOS, and web players', () => {
    expect(normalizePlatform('Partner amazon_salmon Amazon;Echo_Dot;abc;;tpapi').category).toBe('smart_speaker')
    expect(normalizePlatform('Partner android_tv Amazon;AFTMM;abc;;tpapi').category).toBe('tv_console')
    expect(normalizePlatform('OS X 10.13.6 [x86 8]').category).toBe('macos')
    expect(normalizePlatform('web_player osx chrome').category).toBe('web')
  })

  it('extracts podcast, audiobook, and video non-music streams', () => {
    const podcast = normalizeNonMusicStream({
      ts: '2024-01-01T12:00:00Z',
      ms_played: 1_200_000,
      episode_name: 'Ep 1',
      episode_show_name: 'Tape Notes',
      spotify_episode_uri: 'spotify:episode:1',
    })
    expect(podcast?.kind).toBe('podcast')
    expect(podcast?.showName).toBe('Tape Notes')

    const video = normalizeNonMusicStream(
      {
        ts: '2024-01-02T12:00:00Z',
        ms_played: 45_000,
        episode_name: 'Live Clip',
      },
      true,
    )
    expect(video?.kind).toBe('video')
  })
})

describe('summarizeStreams', () => {
  it('builds all-time top lists, yearly buckets, discovery, streaks, and sessions', () => {
    const streams: MusicStream[] = [
      // 2025-01-02: Artist 1, Song 1 (session 1)
      makeStream({
        tsMs: Date.parse('2025-01-02T10:00:00Z'),
        msPlayed: 180_000,
        trackUri: 'spotify:track:t1',
        trackName: 'Song 1',
        albumArtistName: 'Artist 1',
        albumName: 'Album 1',
      }),
      // 10 mins later -> same continuous session
      makeStream({
        tsMs: Date.parse('2025-01-02T10:10:00Z'),
        msPlayed: 200_000,
        trackUri: 'spotify:track:t2',
        trackName: 'Song 2',
        albumArtistName: 'Artist 1',
        albumName: 'Album 1',
        shuffle: true,
      }),
      // 2025-01-03: consecutive day streak (day 2)
      makeStream({
        tsMs: Date.parse('2025-01-03T18:00:00Z'),
        msPlayed: 240_000,
        trackUri: 'spotify:track:t1',
        trackName: 'Song 1',
        albumArtistName: 'Artist 1',
        albumName: 'Album 1',
        country: 'JP',
        platformCategory: 'macos',
        platformRaw: 'osx',
      }),
      // 2026-01-05: Artist 1 returns, Artist 2 is new
      makeStream({
        tsMs: Date.parse('2026-01-05T22:00:00Z'),
        msPlayed: 150_000,
        trackUri: 'spotify:track:t1',
        trackName: 'Song 1',
        albumArtistName: 'Artist 1',
        albumName: 'Album 1',
      }),
      makeStream({
        tsMs: Date.parse('2026-01-05T22:05:00Z'),
        msPlayed: 120_000,
        trackUri: 'spotify:track:t3',
        trackName: 'Song 3',
        albumArtistName: 'Artist 2',
        albumName: 'Album 2',
        skipped: true,
        completed: false,
        reasonEnd: 'fwdbtn',
      }),
    ]

    const summary = summarizeStreams(streams, 10, { useUtc: true })
    expect(summary.totalMusicPlays).toBe(5)
    expect(summary.uniqueArtists).toBe(2)
    expect(summary.windows.all_time.songs[0].key).toBe('spotify:track:t1')
    expect(summary.windows.all_time.songs[0].yearlyMs?.['2025']).toBe(420_000)
    expect(Object.keys(summary.yearly)).toEqual(['2025', '2026'])

    // Discovery: 2025 has 1 new artist, 2026 has 1 new + 1 returning
    const y2025 = summary.yearlyTrends.find((y) => y.year === '2025')
    const y2026 = summary.yearlyTrends.find((y) => y.year === '2026')
    expect(y2025?.newArtists).toBe(1)
    expect(y2026?.newArtists).toBe(1)
    expect(y2026?.returningArtists).toBe(1)

    // Streaks & peak day
    expect(summary.habits.longestStreak?.days).toBe(2)
    expect(summary.habits.peakDay?.date).toBe('2025-01-02')
    expect(summary.habits.longestSession?.playCount).toBe(2)

    // Countries & platforms
    expect(summary.countries.map((c) => c.code)).toContain('JP')
    expect(summary.platforms.map((p) => p.category)).toContain('macos')
  })
})

describe('SpotKit unified Interactive Demo', () => {
  it('generates a multi-year demo summary from the shared catalog with artwork', () => {
    const demo = getDemoSummary()
    expect(demo.totalMusicPlays).toBeGreaterThan(20_000)
    expect(Object.keys(demo.yearly).length).toBe(6)
    expect(demo.monthlyTimeline.length).toBeGreaterThanOrEqual(60)
    expect(demo.habits.longestStreak?.days).toBeGreaterThanOrEqual(30)
    expect(demo.countries.length).toBeGreaterThanOrEqual(5)
    expect(demo.nonMusic.podcastPlays).toBeGreaterThan(50)

    const topAlbum = demo.windows.all_time.albums[0]
    const art = getDemoArtworkForEntity('albums', topAlbum.title, topAlbum.subtitle)
    expect(art).not.toBeNull()
    expect(art?.url).toBeTruthy()
  })
})
