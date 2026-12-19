// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

export type SpotifyReason =
  | 'trackdone'
  | 'fwdbtn'
  | 'backbtn'
  | 'clickrow'
  | 'appload'
  | 'unknown'
  | string

export type SpotifyExtendedStreamingRow = {
  ts: string
  platform?: string | null
  ms_played: number
  conn_country?: string | null

  master_metadata_track_name?: string | null
  master_metadata_album_artist_name?: string | null
  master_metadata_album_album_name?: string | null
  spotify_track_uri?: string | null

  episode_name?: string | null
  episode_show_name?: string | null
  spotify_episode_uri?: string | null

  audiobook_title?: string | null
  audiobook_uri?: string | null
  audiobook_chapter_uri?: string | null
  audiobook_chapter_title?: string | null

  reason_start?: SpotifyReason | null
  reason_end?: SpotifyReason | null
  shuffle?: boolean | null
  skipped?: boolean | null
  offline?: boolean | null
  offline_timestamp?: number | null
  incognito_mode?: boolean | null
}

export type PlatformCategory =
  | 'ios'
  | 'macos'
  | 'windows'
  | 'android'
  | 'web'
  | 'smart_speaker'
  | 'tv_console'
  | 'linux'
  | 'other'

export type StartReasonCategory =
  | 'trackdone'
  | 'fwdbtn'
  | 'backbtn'
  | 'clickrow'
  | 'appload'
  | 'remote'
  | 'playbtn'
  | 'other'

export type EndReasonCategory =
  | 'trackdone'
  | 'fwdbtn'
  | 'endplay'
  | 'backbtn'
  | 'remote'
  | 'logout'
  | 'unexpected_exit'
  | 'other'

export type NonMusicKind = 'podcast' | 'audiobook' | 'video'

export type NonMusicStream = {
  tsMs: number
  msPlayed: number
  kind: NonMusicKind
  title: string
  showName: string
  platformCategory: PlatformCategory
  country: string
}

export type MusicStream = {
  tsMs: number
  msPlayed: number

  trackUri: string | null
  trackName: string
  albumArtistName: string
  albumName: string

  skipped: boolean
  completed: boolean
  shuffle: boolean
  offline: boolean
  incognito: boolean

  platformRaw: string
  platformCategory: PlatformCategory
  country: string
  reasonStart: StartReasonCategory
  reasonEnd: EndReasonCategory
}

export type TopEntity = {
  key: string
  label: string
  title: string
  subtitle: string
  albumName?: string
  msPlayed: number
  playCount: number
  skipCount: number
  completedCount: number
  firstTsMs: number
  lastTsMs: number
  yearlyMs?: Record<string, number>
}

export type ScopeStats = {
  totalMsPlayed: number
  totalPlays: number
  uniqueSongs: number
  uniqueAlbums: number
  uniqueArtists: number
  skipCount: number
  completedCount: number
  shuffleCount: number
  offlineCount: number
  activeDays: number
}

export type ScopeBucket = {
  stats: ScopeStats
  songs: TopEntity[]
  albums: TopEntity[]
  artists: TopEntity[]
}

export type TimeWindowKey = 'last_1_month' | 'last_1_year' | 'last_5_years' | 'all_time'

export type WindowedTopLists = Record<TimeWindowKey, ScopeBucket>

export type YearlyTopLists = Record<string, ScopeBucket>

export type MonthlyTimelinePoint = {
  monthKey: string // YYYY-MM
  year: string
  label: string // e.g. "Jan 2021"
  msPlayed: number
  playCount: number
  uniqueArtists: number
  uniqueSongs: number
  skipRate: number
  shuffleRate: number
  topArtist: string
  topArtistMs: number
}

export type YearlyTrendPoint = {
  year: string
  msPlayed: number
  playCount: number
  activeDays: number
  avgMinutesPerActiveDay: number
  uniqueArtists: number
  uniqueSongs: number
  uniqueAlbums: number
  newArtists: number
  returningArtists: number
  newSongs: number
  returningSongs: number
  skipRate: number
  completionRate: number
  shuffleRate: number
  offlineRate: number
  topArtist: string
  topArtistMs: number
  topSong: string
  topSongArtist: string
  topSongMs: number
  topAlbum: string
  topAlbumArtist: string
  topAlbumMs: number
}

export type ArtistTimelineSeries = {
  key: string
  name: string
  totalMs: number
  totalPlays: number
  yearlyMs: Record<string, number>
}

export type HourlyBucket = {
  hour: number // 0..23
  label: string
  msPlayed: number
  playCount: number
}

export type WeekdayBucket = {
  day: number // 0=Mon..6=Sun
  label: string
  shortLabel: string
  msPlayed: number
  playCount: number
}

export type StreakRecord = {
  days: number
  startDate: string // YYYY-MM-DD
  endDate: string // YYYY-MM-DD
}

export type PeakDayRecord = {
  date: string // YYYY-MM-DD
  msPlayed: number
  playCount: number
  topArtist: string
}

export type PeakSessionRecord = {
  startTsMs: number
  endTsMs: number
  durationMs: number
  playCount: number
  topArtist: string
}

export type ReasonBreakdownItem = {
  key: string
  label: string
  count: number
  share: number
}

export type LoyaltyHighlight = {
  key: string
  title: string
  subtitle: string
  albumName?: string
  playCount: number
  skipCount: number
  completedCount: number
  skipRate: number
  msPlayed: number
}

export type ListeningHabits = {
  byHour: HourlyBucket[]
  byWeekday: WeekdayBucket[]
  heatmap: { msPlayed: number; playCount: number }[][] // [7][24] Mon=0..Sun=6
  chronotype: {
    label: string
    description: string
    peakHour: number
    peakHourLabel: string
  }
  weekdayMs: number
  weekendMs: number
  activeDays: number
  totalSpanDays: number
  longestStreak: StreakRecord | null
  peakDay: PeakDayRecord | null
  longestSession: PeakSessionRecord | null
  shuffleRate: number
  skipRate: number
  completionRate: number
  offlineRate: number
  incognitoCount: number
  incognitoRate: number
  avgPlayMs: number
  startReasons: ReasonBreakdownItem[]
  endReasons: ReasonBreakdownItem[]
  mostSkippedSongs: LoyaltyHighlight[]
  neverSkippedSongs: LoyaltyHighlight[]
}

export type PlatformSummaryItem = {
  category: PlatformCategory
  label: string
  msPlayed: number
  playCount: number
  share: number
  topDevices: { name: string; playCount: number; msPlayed: number }[]
}

export type PlatformYearlyPoint = {
  year: string
} & Record<PlatformCategory, number>

export type CountrySummaryItem = {
  code: string
  name: string
  msPlayed: number
  playCount: number
  share: number
  firstYear: string
  lastYear: string
  activeYears: number
}

export type NonMusicSummary = {
  podcastPlays: number
  podcastMsPlayed: number
  uniqueShows: number
  audiobookPlays: number
  audiobookMsPlayed: number
  videoPlays: number
  videoMsPlayed: number
  topPodcastShows: {
    name: string
    playCount: number
    msPlayed: number
  }[]
}

export type SummaryResult = {
  generatedAtTsMs: number
  minTsMs: number | null
  maxTsMs: number | null

  sourceLabel?: string
  parsedFilesCount?: number

  totalMusicMsPlayed: number
  totalMusicPlays: number
  uniqueSongs: number
  uniqueAlbums: number
  uniqueArtists: number

  windows: WindowedTopLists
  yearly: YearlyTopLists

  monthlyTimeline: MonthlyTimelinePoint[]
  yearlyTrends: YearlyTrendPoint[]
  topArtistsTimeline: ArtistTimelineSeries[]

  habits: ListeningHabits
  platforms: PlatformSummaryItem[]
  platformTrends: PlatformYearlyPoint[]
  countries: CountrySummaryItem[]
  nonMusic: NonMusicSummary
}

export type ProcessorProgressStage = 'unzip' | 'parse' | 'analyze' | 'aggregate' | 'done'

export type ProcessorProgress =
  | {
      stage: Exclude<ProcessorProgressStage, 'done'>
      message: string
      processedFiles?: number
      totalFiles?: number
      streamsParsed?: number
      percent?: number
      recentLogs?: string[]
    }
  | { stage: 'done'; message: string }

export type WorkerRequest =
  | {
      type: 'processZip'
      zipFile: File
      topN: number
    }

export type WorkerResponse =
  | { type: 'progress'; progress: ProcessorProgress }
  | { type: 'result'; summary: SummaryResult }
  | { type: 'error'; error: string }
