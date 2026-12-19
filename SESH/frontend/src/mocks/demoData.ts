// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import {
  SPOTKIT_DEMO_ALBUMS,
  resolveDemoAlbumArtwork,
  type SharedMockAlbumSpec,
  type SharedMockTrackSpec,
} from '../../../../shared/spotkitDemoCatalog'
import { summarizeStreams } from '../lib/spotify/aggregate'
import type {
  EndReasonCategory,
  MusicStream,
  NonMusicStream,
  PlatformCategory,
  ProcessorProgress,
  StartReasonCategory,
  SummaryResult,
} from '../lib/spotify/types'

export { SPOTKIT_DEMO_ALBUMS }

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function extractReleaseYear(releaseDate: string): number {
  const m = /^(\d{4})/.exec(releaseDate)
  return m ? Number(m[1]) : 2020
}

// Circadian weights (hours 0..23): realistic Prime-Time / Night-Owl curve
const HOUR_WEIGHTS = [
  1.4, 0.7, 0.3, 0.15, 0.15, 0.25, // 0-5
  0.5, 1.3, 2.8, 3.6, 3.8, 3.5, // 6-11
  3.4, 3.7, 4.1, 4.4, 4.8, 5.6, // 12-17
  6.2, 5.8, 5.3, 4.7, 3.6, 2.3, // 18-23
]

const HOUR_CUMULATIVE: number[] = (() => {
  const total = HOUR_WEIGHTS.reduce((s, w) => s + w, 0)
  let acc = 0
  return HOUR_WEIGHTS.map((w) => {
    acc += w / total
    return acc
  })
})()

function sampleHour(rand: () => number): number {
  const r = rand()
  for (let h = 0; h < 24; h++) {
    if (r <= HOUR_CUMULATIVE[h]) return h
  }
  return 19
}

// Era affinity boosts to create distinct musical eras across 2021-2026
const ERA_ARTIST_BOOSTS: Record<number, Record<string, number>> = {
  2021: { 'Tame Impala': 3.2, 'Daft Punk': 2.6, 'The Weeknd': 2.4, 'Frank Ocean': 2.0 },
  2022: { 'Fred again..': 3.6, 'Beyoncé': 2.2, 'Bad Bunny': 2.6, 'RÜFÜS DU SOL': 2.2 },
  2023: { 'Skrillex': 3.2, 'Jungle': 2.8, 'Lorde': 2.1, 'Travis Scott': 2.3, 'Chase & Status': 2.5 },
  2024: { 'Charli xcx': 3.8, 'Magdalena Bay': 3.4, 'Jamie xx': 3.1, 'Justice': 2.6, 'KAYTRANADA': 2.4 },
  2025: { 'Chris Lake': 3.4, 'Peggy Gou': 2.7, 'Sammy Virji': 3.0, 'Kendrick Lamar': 2.5, 'Fred again..': 2.2 },
  2026: { 'Magdalena Bay': 3.2, 'Jamie xx': 3.0, 'Disclosure': 2.8, 'Tame Impala': 2.3, 'Ben Böhmer': 2.6 },
}

const PLATFORM_RAW_MAP: Record<PlatformCategory, string[]> = {
  ios: ['iOS 17.4 (iPhone15,3)', 'iOS 18.2 (iPhone16,2)', 'ios'],
  macos: ['OS X 14.5 [arm64]', 'osx'],
  smart_speaker: ['Partner sonos Sonos;One;tpapi', 'Partner amazon_salmon Amazon;Echo_Dot;tpapi'],
  tv_console: ['Partner android_tv AppleTV;4K;tpapi'],
  web: ['web_player osx chrome'],
  windows: ['Windows 11 (x64)'],
  android: ['Android 14 (Pixel 8)'],
  linux: ['Linux'],
  other: ['CarPlay'],
}

function pickPlatformForYear(year: number, rand: () => number): {
  category: PlatformCategory
  raw: string
} {
  const r = rand()
  let category: PlatformCategory = 'ios'
  if (year <= 2022) {
    if (r < 0.56) category = 'ios'
    else if (r < 0.78) category = 'macos'
    else if (r < 0.9) category = 'smart_speaker'
    else if (r < 0.96) category = 'web'
    else category = 'tv_console'
  } else if (year <= 2024) {
    if (r < 0.62) category = 'ios'
    else if (r < 0.8) category = 'macos'
    else if (r < 0.91) category = 'smart_speaker'
    else if (r < 0.96) category = 'tv_console'
    else category = 'web'
  } else {
    if (r < 0.66) category = 'ios'
    else if (r < 0.83) category = 'macos'
    else if (r < 0.92) category = 'smart_speaker'
    else if (r < 0.97) category = 'tv_console'
    else category = 'web'
  }
  const choices = PLATFORM_RAW_MAP[category]
  const raw = choices[Math.floor(rand() * choices.length)]
  return { category, raw }
}

function pickCountryForDay(year: number, dayOfYear: number, rand: () => number): string {
  // Occasional realistic travel bursts + tiny offline ZZ slice
  if (rand() < 0.015) return 'ZZ'
  if (year === 2022 && dayOfYear >= 165 && dayOfYear <= 174) return 'GB'
  if (year === 2023 && dayOfYear >= 85 && dayOfYear <= 95) return 'JP'
  if (year === 2023 && dayOfYear >= 310 && dayOfYear <= 316) return 'MX'
  if (year === 2024 && dayOfYear >= 200 && dayOfYear <= 208) return 'DE'
  if (year === 2025 && dayOfYear >= 130 && dayOfYear <= 137) return 'FR'
  if (year === 2026 && dayOfYear >= 50 && dayOfYear <= 54) return 'CA'
  return 'US'
}

const DEMO_PODCAST_SHOWS = [
  { name: 'Tape Notes', avgMin: 48, episodes: ['Jamie xx — In Waves', 'Fred again.. — ten days', 'Magdalena Bay — Imaginal Disk'] },
  { name: 'Resident Advisor Exchange', avgMin: 55, episodes: ['RA.912 — Disclosure', 'RA.884 — Peggy Gou', 'RA.940 — Sammy Virji'] },
  { name: 'Song Exploder', avgMin: 24, episodes: ['Tame Impala — The Less I Know The Better', 'Lorde — Supercut', 'Daft Punk — Instant Crush'] },
  { name: 'Switched On Pop', avgMin: 36, episodes: ['The Anatomy of Brat Summer', 'Why 124 BPM Rules the Club'] },
]

let cachedDemoSummary: SummaryResult | null = null

export function getDemoSummary(): SummaryResult {
  if (cachedDemoSummary) return cachedDemoSummary

  const rand = mulberry32(20260413)
  const streams: MusicStream[] = []
  const nonMusicStreams: NonMusicStream[] = []

  // Build weighted album pools per year (respecting releaseDate so discovery curves are natural)
  const startYear = 2021
  const endYear = 2026

  // Track artist -> album list for quick weighted sampling
  type WeightedAlbum = {
    album: SharedMockAlbumSpec
    tracks: { spec: SharedMockTrackSpec; weight: number }[]
    cumWeight: number
  }

  for (let year = startYear; year <= endYear; year++) {
    const eligibleAlbums = SPOTKIT_DEMO_ALBUMS.filter(
      (alb) => extractReleaseYear(alb.releaseDate) <= year,
    )
    const boosts = ERA_ARTIST_BOOSTS[year] ?? {}

    const weightedAlbums: { item: WeightedAlbum; weight: number }[] = []
    let totalAlbumWeight = 0

    for (const alb of eligibleAlbums) {
      const relYear = extractReleaseYear(alb.releaseDate)
      const isNewRelease = relYear === year
      const artistBoost = boosts[alb.artistName] ?? 1.0
      const likedRatio =
        alb.tracks.length > 0
          ? alb.tracks.filter((t) => t.liked).length / alb.tracks.length
          : 0.3

      const weight =
        (0.6 + likedRatio * 2.2) *
        artistBoost *
        (isNewRelease ? 1.85 : 1.0)

      let trackAcc = 0
      const tracks = alb.tracks.map((t) => {
        const tw = (t.liked ? 2.6 : 0.7) * (t.topRank ? 1.8 : 1.0)
        trackAcc += tw
        return { spec: t, weight: trackAcc }
      })

      totalAlbumWeight += weight
      weightedAlbums.push({
        item: { album: alb, tracks, cumWeight: trackAcc },
        weight: totalAlbumWeight,
      })
    }

    const pickAlbumAndTrack = (): { album: SharedMockAlbumSpec; track: SharedMockTrackSpec } => {
      const r = rand() * totalAlbumWeight
      let chosen = weightedAlbums[0].item
      for (let i = 0; i < weightedAlbums.length; i++) {
        if (r <= weightedAlbums[i].weight) {
          chosen = weightedAlbums[i].item
          break
        }
      }
      const tr = rand() * chosen.cumWeight
      let track = chosen.tracks[0].spec
      for (let i = 0; i < chosen.tracks.length; i++) {
        if (tr <= chosen.tracks[i].weight) {
          track = chosen.tracks[i].spec
          break
        }
      }
      return { album: chosen.album, track }
    }

    const daysInYear = year === 2024 ? 366 : 365
    // Keep a ~45-day streak in 2024 and a 28-day streak in 2025, with occasional rest days elsewhere
    for (let day = 0; day < daysInYear; day++) {
      // Stop mid-December 2026 to match current year feel
      if (year === 2026 && day > 350) break

      const dateMs = Date.UTC(year, 0, 1 + day)
      const dow = new Date(dateMs).getUTCDay()
      const isWeekend = dow === 0 || dow === 6

      const inStreakWindow =
        (year === 2024 && day >= 140 && day <= 188) ||
        (year === 2025 && day >= 240 && day <= 270)

      // Occasional rest days (~10% of days outside streak windows)
      if (!inStreakWindow && rand() < 0.1) continue

      const isBingeDay = year === 2024 && day === 168
      const basePlays = isBingeDay
        ? 112
        : Math.round((isWeekend ? 17 : 13) + rand() * 11)

      const country = pickCountryForDay(year, day, rand)
      let prevEndMs = 0

      // Anchor 1 session on binge day so continuous session metric shines
      let bingeCursorMs = Date.UTC(year, 0, 1 + day, 14, 5, 0)

      for (let p = 0; p < basePlays; p++) {
        const { album, track } = pickAlbumAndTrack()
        const fullDurationMs = track.durationSec * 1000

        // Liked & top-ranked tracks are skipped far less often
        const baseSkipProb = track.liked ? 0.08 : 0.34
        const skipped = rand() < baseSkipProb
        const completed = !skipped && rand() < 0.88

        const msPlayed = skipped
          ? Math.round(4000 + rand() * Math.min(28000, fullDurationMs * 0.3))
          : completed
            ? fullDurationMs
            : Math.round(fullDurationMs * (0.45 + rand() * 0.45))

        let tsMs: number
        if (isBingeDay && p < 46) {
          tsMs = bingeCursorMs
          bingeCursorMs += msPlayed + Math.round(rand() * 8000)
        } else {
          const hour = sampleHour(rand)
          const min = Math.floor(rand() * 60)
          const sec = Math.floor(rand() * 60)
          tsMs = Date.UTC(year, 0, 1 + day, hour, min, sec)
          if (tsMs <= prevEndMs && rand() < 0.5) {
            tsMs = prevEndMs + 1000
          }
        }
        prevEndMs = tsMs + msPlayed

        const { category: platformCategory, raw: platformRaw } = pickPlatformForYear(year, rand)
        const shuffle = rand() < (year >= 2024 ? 0.42 : 0.51)
        const offline = country === 'ZZ' || rand() < 0.045
        const incognito = rand() < 0.008

        const reasonStart: StartReasonCategory =
          p === 0
            ? 'appload'
            : skipped && rand() < 0.55
              ? 'fwdbtn'
              : rand() < 0.62
                ? 'trackdone'
                : rand() < 0.72
                  ? 'clickrow'
                  : 'remote'

        const reasonEnd: EndReasonCategory = skipped
          ? 'fwdbtn'
          : completed
            ? 'trackdone'
            : rand() < 0.7
              ? 'endplay'
              : 'unexpected_exit'

        streams.push({
          tsMs,
          msPlayed,
          trackUri: `spotify:track:${album.id}_${track.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
          trackName: track.name,
          albumArtistName: album.artistName,
          albumName: album.name,
          skipped,
          completed,
          shuffle,
          offline,
          incognito,
          platformRaw,
          platformCategory,
          country,
          reasonStart,
          reasonEnd,
        })
      }

      // ~1 podcast every ~12 days
      if (day % 12 === 3) {
        const show = DEMO_PODCAST_SHOWS[(day + year) % DEMO_PODCAST_SHOWS.length]
        const ep = show.episodes[day % show.episodes.length]
        nonMusicStreams.push({
          tsMs: Date.UTC(year, 0, 1 + day, 9, 15, 0),
          msPlayed: Math.round((show.avgMin * (0.65 + rand() * 0.35)) * 60_000),
          kind: 'podcast',
          title: ep,
          showName: show.name,
          platformCategory: 'ios',
          country,
        })
      }

      // Occasional video stream
      if (day % 90 === 15) {
        nonMusicStreams.push({
          tsMs: Date.UTC(year, 0, 1 + day, 20, 30, 0),
          msPlayed: Math.round((3 + rand() * 4) * 60_000),
          kind: 'video',
          title: 'Live Session Clip',
          showName: 'Spotify Video',
          platformCategory: 'ios',
          country,
        })
      }
    }
  }

  cachedDemoSummary = summarizeStreams(streams, 50, {
    useUtc: true,
    nonMusicStreams,
    sourceLabel: 'SpotKit Demo Archive (2021–2026)',
    parsedFilesCount: 6,
  })
  return cachedDemoSummary
}

// Fast lookup maps for matching TopEntity items to SpotKit demo artwork
const ALBUM_BY_NAME_ARTIST = new Map<string, SharedMockAlbumSpec>()
const ALBUM_BY_ARTIST = new Map<string, SharedMockAlbumSpec>()

for (const alb of SPOTKIT_DEMO_ALBUMS) {
  ALBUM_BY_NAME_ARTIST.set(
    `${alb.name.toLowerCase()}|${alb.artistName.toLowerCase()}`,
    alb,
  )
  if (!ALBUM_BY_ARTIST.has(alb.artistName.toLowerCase())) {
    ALBUM_BY_ARTIST.set(alb.artistName.toLowerCase(), alb)
  }
}

export function getDemoArtworkForEntity(
  kind: 'songs' | 'albums' | 'artists',
  title: string,
  subtitle: string,
  albumName?: string,
): { url: string; fallbackUrl: string } | null {
  let matched: SharedMockAlbumSpec | undefined
  if (kind === 'albums') {
    matched = ALBUM_BY_NAME_ARTIST.get(`${title.toLowerCase()}|${subtitle.toLowerCase()}`)
  } else if (kind === 'songs') {
    if (albumName) {
      matched = ALBUM_BY_NAME_ARTIST.get(`${albumName.toLowerCase()}|${subtitle.toLowerCase()}`)
    }
    if (!matched) {
      matched = ALBUM_BY_ARTIST.get(subtitle.toLowerCase())
    }
  } else {
    matched = ALBUM_BY_ARTIST.get(title.toLowerCase())
  }

  if (!matched) return null
  const resolved = resolveDemoAlbumArtwork({
    albumId: matched.id,
    albumName: matched.name,
    artistName: matched.artistName,
    colorA: matched.colorA,
    colorB: matched.colorB,
    accent: matched.accent,
  })
  return { url: resolved.url, fallbackUrl: resolved.fallbackUrl }
}

export const DEMO_PROCESSING_FRAMES: ProcessorProgress[] = [
  {
    stage: 'unzip',
    message: 'Opening SpotKit Demo Archive (my_spotify_data.zip)…',
    percent: 12,
    recentLogs: ['Opened my_spotify_data.zip (6 audio history files)'],
  },
  {
    stage: 'parse',
    message: 'Parsed 3/6: Streaming_History_Audio_2023_2.json',
    processedFiles: 3,
    totalFiles: 6,
    streamsParsed: 14820,
    percent: 42,
    recentLogs: [
      'Parsed Streaming_History_Audio_2023_2.json (14,820 streams)',
      'Parsed Streaming_History_Audio_2022_1.json (9,940 streams)',
      'Parsed Streaming_History_Audio_2021_0.json (4,980 streams)',
    ],
  },
  {
    stage: 'parse',
    message: 'Parsed 6/6: Streaming_History_Audio_2026_5.json',
    processedFiles: 6,
    totalFiles: 6,
    streamsParsed: 29850,
    percent: 72,
    recentLogs: [
      'Parsed Streaming_History_Audio_2026_5.json (29,850 streams)',
      'Indexed 150+ podcast & video entries',
      'Parsed Streaming_History_Audio_2025_4.json',
    ],
  },
  {
    stage: 'analyze',
    message: 'Analyzing circadian rhythm, streaks, discovery & platform footprint…',
    processedFiles: 6,
    totalFiles: 6,
    streamsParsed: 29850,
    percent: 88,
    recentLogs: [
      'Computed 7×24 listening heatmap & continuous sessions',
      'Detected multi-year artist eras & discovery curves',
    ],
  },
  {
    stage: 'aggregate',
    message: 'Finalizing rolling windows, calendar eras & top rankings…',
    processedFiles: 6,
    totalFiles: 6,
    streamsParsed: 29850,
    percent: 98,
    recentLogs: [
      'Ranked top songs, albums & artists across 6 calendar years',
      'Computed 7×24 listening heatmap & continuous sessions',
    ],
  },
]
