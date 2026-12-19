// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { subYears } from 'date-fns'
import type {
  ArtistTimelineSeries,
  CountrySummaryItem,
  EndReasonCategory,
  HourlyBucket,
  ListeningHabits,
  LoyaltyHighlight,
  MonthlyTimelinePoint,
  MusicStream,
  NonMusicKind,
  NonMusicStream,
  NonMusicSummary,
  PeakDayRecord,
  PeakSessionRecord,
  PlatformCategory,
  PlatformSummaryItem,
  PlatformYearlyPoint,
  ReasonBreakdownItem,
  ScopeBucket,
  ScopeStats,
  SpotifyExtendedStreamingRow,
  StartReasonCategory,
  StreakRecord,
  SummaryResult,
  TimeWindowKey,
  TopEntity,
  WeekdayBucket,
  YearlyTrendPoint,
} from './types'

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const PLATFORM_LABELS: Record<PlatformCategory, string> = {
  ios: 'iOS / iPadOS',
  macos: 'macOS',
  windows: 'Windows',
  android: 'Android',
  web: 'Web Player',
  smart_speaker: 'Smart Speakers',
  tv_console: 'TV & Consoles',
  linux: 'Linux',
  other: 'Other Devices',
}

const START_REASON_LABELS: Record<StartReasonCategory, string> = {
  trackdone: 'Auto-Played Next',
  fwdbtn: 'Skipped To',
  clickrow: 'Selected Directly',
  backbtn: 'Previous Track',
  remote: 'Spotify Connect / Remote',
  appload: 'App Launch Resume',
  playbtn: 'Play Button',
  other: 'Other',
}

const END_REASON_LABELS: Record<EndReasonCategory, string> = {
  trackdone: 'Finished Track',
  fwdbtn: 'Skipped Forward',
  endplay: 'Ended / Switched',
  backbtn: 'Skipped Back',
  remote: 'Remote Control',
  logout: 'Session Ended',
  unexpected_exit: 'App Closed / Paused',
  other: 'Other',
}

const PLATFORM_CATEGORIES: PlatformCategory[] = [
  'ios',
  'macos',
  'windows',
  'android',
  'web',
  'smart_speaker',
  'tv_console',
  'linux',
  'other',
]

function toTsMs(ts: string): number {
  const ms = Date.parse(ts)
  if (Number.isNaN(ms)) throw new Error(`Invalid timestamp: ${ts}`)
  return ms
}

function safeStr(v: string | null | undefined): string {
  return (v ?? '').trim()
}

export function normalizePlatform(raw?: string | null): {
  category: PlatformCategory
  cleanRaw: string
} {
  const rawStr = safeStr(raw)
  const lower = rawStr.toLowerCase()
  if (!lower || lower === 'not_applicable') {
    return { category: 'other', cleanRaw: rawStr || 'Unknown' }
  }

  let category: PlatformCategory = 'other'
  if (
    lower.includes('android_tv') ||
    lower.includes('playstation') ||
    lower.includes('ps4') ||
    lower.includes('ps5') ||
    lower.includes('xbox') ||
    lower.includes('roku') ||
    lower.includes('firetv') ||
    lower.includes('smart_tv') ||
    /\btv\b/.test(lower)
  ) {
    category = 'tv_console'
  } else if (
    lower.includes('echo') ||
    lower.includes('alexa') ||
    lower.includes('amazon_salmon') ||
    lower.includes('bose') ||
    lower.includes('sonos') ||
    lower.includes('googlehome') ||
    lower.includes('speaker') ||
    lower.includes('chromecast') ||
    lower.includes('tpapi')
  ) {
    category = 'smart_speaker'
  } else if (lower.includes('web_player') || lower.includes('webplayer') || lower === 'web') {
    category = 'web'
  } else if (
    lower.includes('ios') ||
    lower.includes('iphone') ||
    lower.includes('ipad') ||
    lower.includes('ipod')
  ) {
    category = 'ios'
  } else if (lower.includes('osx') || lower.includes('os x') || lower.includes('macos')) {
    category = 'macos'
  } else if (lower.includes('windows') || lower.includes('win32')) {
    category = 'windows'
  } else if (lower.includes('android')) {
    category = 'android'
  } else if (lower.includes('linux')) {
    category = 'linux'
  }

  // Produce a concise, readable raw device label
  let cleanRaw = rawStr
  if (rawStr.startsWith('Partner ')) {
    const parts = rawStr.replace(/^Partner\s+/i, '').split(/\s+/)
    const partnerDesc = parts.slice(1).join(' ').split(';;')[0]
    cleanRaw = partnerDesc ? partnerDesc.replace(/;/g, ' ').replace(/_/g, ' ') : rawStr
  }

  return { category, cleanRaw }
}

export function normalizeStartReason(raw?: string | null): StartReasonCategory {
  const r = safeStr(raw).toLowerCase()
  if (
    r === 'trackdone' ||
    r === 'fwdbtn' ||
    r === 'backbtn' ||
    r === 'clickrow' ||
    r === 'appload' ||
    r === 'remote' ||
    r === 'playbtn'
  ) {
    return r
  }
  return 'other'
}

export function normalizeEndReason(raw?: string | null): EndReasonCategory {
  const r = safeStr(raw).toLowerCase()
  if (
    r === 'trackdone' ||
    r === 'fwdbtn' ||
    r === 'endplay' ||
    r === 'backbtn' ||
    r === 'remote' ||
    r === 'logout'
  ) {
    return r
  }
  if (r.startsWith('unexpected-exit')) return 'unexpected_exit'
  return 'other'
}

export function normalizeCountry(raw?: string | null): string {
  const code = safeStr(raw).toUpperCase()
  return code.length === 2 ? code : ''
}

function getCountryDisplayName(code: string): string {
  if (!code || code === 'ZZ') return 'Unspecified / Offline'
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' })
    return dn.of(code) ?? code
  } catch {
    return code
  }
}

function isMusicRow(row: SpotifyExtendedStreamingRow): boolean {
  const hasTrack = safeStr(row.spotify_track_uri) !== '' && safeStr(row.master_metadata_track_name) !== ''
  if (!hasTrack) return false

  const isEpisode = safeStr(row.spotify_episode_uri) !== '' || safeStr(row.episode_name) !== ''
  if (isEpisode) return false

  const isAudiobook = safeStr(row.audiobook_uri) !== '' || safeStr(row.audiobook_title) !== ''
  if (isAudiobook) return false

  return true
}

export function normalizeMusicStream(row: SpotifyExtendedStreamingRow): MusicStream | null {
  if (!isMusicRow(row)) return null

  const trackName = safeStr(row.master_metadata_track_name)
  const albumArtistName = safeStr(row.master_metadata_album_artist_name)
  const albumName = safeStr(row.master_metadata_album_album_name)
  if (!trackName || !albumArtistName) return null

  const msPlayed = Math.max(0, row.ms_played ?? 0)
  const reasonStart = normalizeStartReason(row.reason_start)
  const reasonEnd = normalizeEndReason(row.reason_end)
  const { category: platformCategory, cleanRaw: platformRaw } = normalizePlatform(row.platform)

  const skipped =
    row.skipped !== null && row.skipped !== undefined
      ? Boolean(row.skipped)
      : reasonEnd === 'fwdbtn' && msPlayed < 30_000

  return {
    tsMs: toTsMs(row.ts),
    msPlayed,
    trackUri: safeStr(row.spotify_track_uri) || null,
    trackName,
    albumArtistName,
    albumName,
    skipped,
    completed: reasonEnd === 'trackdone',
    shuffle: Boolean(row.shuffle),
    offline: Boolean(row.offline),
    incognito: Boolean(row.incognito_mode),
    platformRaw,
    platformCategory,
    country: normalizeCountry(row.conn_country),
    reasonStart,
    reasonEnd,
  }
}

export function normalizeNonMusicStream(
  row: SpotifyExtendedStreamingRow,
  isVideoFile = false,
): NonMusicStream | null {
  const episodeName = safeStr(row.episode_name)
  const showName = safeStr(row.episode_show_name)
  const audiobookTitle = safeStr(row.audiobook_title)
  const audiobookChapter = safeStr(row.audiobook_chapter_title)

  let kind: NonMusicKind | null = null
  let title = ''
  let container = ''

  if (audiobookTitle || safeStr(row.audiobook_uri)) {
    kind = 'audiobook'
    title = audiobookChapter || audiobookTitle || 'Audiobook Chapter'
    container = audiobookTitle || 'Audiobooks'
  } else if (isVideoFile && !safeStr(row.spotify_track_uri)) {
    kind = 'video'
    title = episodeName || safeStr(row.master_metadata_track_name) || 'Video Stream'
    container = showName || 'Spotify Video'
  } else if (episodeName || safeStr(row.spotify_episode_uri)) {
    kind = 'podcast'
    title = episodeName || 'Podcast Episode'
    container = showName || 'Unknown Podcast'
  }

  if (!kind) return null

  const { category: platformCategory } = normalizePlatform(row.platform)
  return {
    tsMs: toTsMs(row.ts),
    msPlayed: Math.max(0, row.ms_played ?? 0),
    kind,
    title,
    showName: container,
    platformCategory,
    country: normalizeCountry(row.conn_country),
  }
}

type EntityAcc = {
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
}

type ScopeAcc = {
  totalMsPlayed: number
  totalPlays: number
  skipCount: number
  completedCount: number
  shuffleCount: number
  offlineCount: number
  days: Set<string>
  songs: Map<string, EntityAcc>
  albums: Map<string, EntityAcc>
  artists: Map<string, EntityAcc>
}

function createScopeAcc(): ScopeAcc {
  return {
    totalMsPlayed: 0,
    totalPlays: 0,
    skipCount: 0,
    completedCount: 0,
    shuffleCount: 0,
    offlineCount: 0,
    days: new Set(),
    songs: new Map(),
    albums: new Map(),
    artists: new Map(),
  }
}

function upsertEntity(
  map: Map<string, EntityAcc>,
  key: string,
  label: string,
  title: string,
  subtitle: string,
  albumName: string | undefined,
  s: MusicStream,
): void {
  const existing = map.get(key)
  if (!existing) {
    map.set(key, {
      label,
      title,
      subtitle,
      albumName,
      msPlayed: s.msPlayed,
      playCount: 1,
      skipCount: s.skipped ? 1 : 0,
      completedCount: s.completed ? 1 : 0,
      firstTsMs: s.tsMs,
      lastTsMs: s.tsMs,
    })
    return
  }
  existing.msPlayed += s.msPlayed
  existing.playCount += 1
  existing.skipCount += s.skipped ? 1 : 0
  existing.completedCount += s.completed ? 1 : 0
  if (s.tsMs < existing.firstTsMs) existing.firstTsMs = s.tsMs
  if (s.tsMs > existing.lastTsMs) existing.lastTsMs = s.tsMs
}

function upsertScope(
  acc: ScopeAcc,
  dayKey: string,
  song: { key: string; label: string; title: string; subtitle: string; albumName?: string },
  album: { key: string; label: string; title: string; subtitle: string; albumName?: string },
  artist: { key: string; label: string; title: string; subtitle: string },
  s: MusicStream,
): void {
  acc.totalMsPlayed += s.msPlayed
  acc.totalPlays += 1
  if (s.skipped) acc.skipCount += 1
  if (s.completed) acc.completedCount += 1
  if (s.shuffle) acc.shuffleCount += 1
  if (s.offline) acc.offlineCount += 1
  acc.days.add(dayKey)

  upsertEntity(acc.songs, song.key, song.label, song.title, song.subtitle, song.albumName, s)
  upsertEntity(acc.albums, album.key, album.label, album.title, album.subtitle, album.albumName, s)
  upsertEntity(acc.artists, artist.key, artist.label, artist.title, artist.subtitle, undefined, s)
}

function toTopEntities(map: Map<string, EntityAcc>, topN: number): TopEntity[] {
  const arr: TopEntity[] = []
  for (const [key, acc] of map.entries()) {
    arr.push({
      key,
      label: acc.label,
      title: acc.title,
      subtitle: acc.subtitle,
      albumName: acc.albumName,
      msPlayed: acc.msPlayed,
      playCount: acc.playCount,
      skipCount: acc.skipCount,
      completedCount: acc.completedCount,
      firstTsMs: acc.firstTsMs,
      lastTsMs: acc.lastTsMs,
    })
  }
  arr.sort((a, b) => b.msPlayed - a.msPlayed || b.playCount - a.playCount || a.label.localeCompare(b.label))
  return arr.slice(0, topN)
}

function toScopeStats(acc: ScopeAcc): ScopeStats {
  return {
    totalMsPlayed: acc.totalMsPlayed,
    totalPlays: acc.totalPlays,
    uniqueSongs: acc.songs.size,
    uniqueAlbums: acc.albums.size,
    uniqueArtists: acc.artists.size,
    skipCount: acc.skipCount,
    completedCount: acc.completedCount,
    shuffleCount: acc.shuffleCount,
    offlineCount: acc.offlineCount,
    activeDays: acc.days.size,
  }
}

function toScopeBucket(acc: ScopeAcc, topN: number): ScopeBucket {
  return {
    stats: toScopeStats(acc),
    songs: toTopEntities(acc.songs, topN),
    albums: toTopEntities(acc.albums, topN),
    artists: toTopEntities(acc.artists, topN),
  }
}

function songIdentity(s: MusicStream): {
  key: string
  label: string
  title: string
  subtitle: string
  albumName?: string
} {
  const key = s.trackUri
    ? s.trackUri
    : `name:${s.trackName}|artist:${s.albumArtistName}|album:${s.albumName}`
  return {
    key,
    label: `${s.trackName} — ${s.albumArtistName}`,
    title: s.trackName,
    subtitle: s.albumArtistName,
    albumName: s.albumName || undefined,
  }
}

function albumIdentity(s: MusicStream): {
  key: string
  label: string
  title: string
  subtitle: string
  albumName?: string
} {
  const title = s.albumName || 'Unknown album'
  return {
    key: `album:${s.albumName}|artist:${s.albumArtistName}`,
    label: `${title} — ${s.albumArtistName}`,
    title,
    subtitle: s.albumArtistName,
    albumName: s.albumName || undefined,
  }
}

function artistIdentity(s: MusicStream): {
  key: string
  label: string
  title: string
  subtitle: string
} {
  return {
    key: `artist:${s.albumArtistName}`,
    label: s.albumArtistName,
    title: s.albumArtistName,
    subtitle: 'Artist',
  }
}

function windowStartMs(windowKey: TimeWindowKey, maxTsMs: number): number {
  switch (windowKey) {
    case 'last_1_month':
      return maxTsMs - 30 * 24 * 60 * 60 * 1000
    case 'last_1_year':
      return subYears(new Date(maxTsMs), 1).getTime()
    case 'last_5_years':
      return subYears(new Date(maxTsMs), 5).getTime()
    case 'all_time':
      return Number.NEGATIVE_INFINITY
  }
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return '12 AM'
  if (hour < 12) return `${hour} AM`
  if (hour === 12) return '12 PM'
  return `${hour - 12} PM`
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function getDateParts(tsMs: number, useUtc: boolean) {
  const d = new Date(tsMs)
  const year = useUtc ? d.getUTCFullYear() : d.getFullYear()
  const monthIdx = useUtc ? d.getUTCMonth() : d.getMonth()
  const day = useUtc ? d.getUTCDate() : d.getDate()
  const hour = useUtc ? d.getUTCHours() : d.getHours()
  const rawDow = useUtc ? d.getUTCDay() : d.getDay() // 0=Sun..6=Sat
  const weekday = (rawDow + 6) % 7 // 0=Mon..6=Sun
  const yearStr = String(year)
  const monthKey = `${yearStr}-${pad2(monthIdx + 1)}`
  const dayKey = `${monthKey}-${pad2(day)}`
  return { year, yearStr, monthIdx, monthKey, dayKey, hour, weekday }
}

function dayNumberFromKey(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number)
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000)
}

function classifyChronotype(byHour: HourlyBucket[]): ListeningHabits['chronotype'] {
  let peakHour = 0
  let peakMs = -1
  for (const b of byHour) {
    if (b.msPlayed > peakMs) {
      peakMs = b.msPlayed
      peakHour = b.hour
    }
  }
  const peakHourLabel = formatHourLabel(peakHour)
  if (peakHour >= 5 && peakHour <= 11) {
    return {
      label: 'Morning Listener',
      description: `Your listening peaks around ${peakHourLabel} — you power up your day with music early.`,
      peakHour,
      peakHourLabel,
    }
  }
  if (peakHour >= 12 && peakHour <= 16) {
    return {
      label: 'Afternoon Groover',
      description: `Your listening peaks around ${peakHourLabel} — midday focus and afternoon momentum dominate.`,
      peakHour,
      peakHourLabel,
    }
  }
  if (peakHour >= 17 && peakHour <= 21) {
    return {
      label: 'Prime-Time Listener',
      description: `Your listening peaks around ${peakHourLabel} — evening commutes and wind-down hours lead the way.`,
      peakHour,
      peakHourLabel,
    }
  }
  return {
    label: 'Night Owl',
    description: `Your listening peaks around ${peakHourLabel} — late-night sessions define your sound.`,
    peakHour,
    peakHourLabel,
  }
}

export type SummarizeOptions = {
  useUtc?: boolean
  nonMusicStreams?: NonMusicStream[]
  sourceLabel?: string
  parsedFilesCount?: number
}

export function summarizeStreams(
  streams: MusicStream[],
  topN: number,
  options: SummarizeOptions = {},
): SummaryResult {
  const { useUtc = false, nonMusicStreams = [], sourceLabel, parsedFilesCount } = options
  const generatedAtTsMs = Date.now()

  // Sort shallow copy chronologically so timelines, discovery, streaks, and sessions are exact
  const sorted = [...streams].sort((a, b) => a.tsMs - b.tsMs)

  const minTsMs = sorted.length > 0 ? sorted[0].tsMs : null
  const maxTsMs = sorted.length > 0 ? sorted[sorted.length - 1].tsMs : null
  const maxForWindows = maxTsMs ?? generatedAtTsMs

  const windowKeys: TimeWindowKey[] = ['last_1_month', 'last_1_year', 'last_5_years', 'all_time']
  const windowAcc: Record<TimeWindowKey, ScopeAcc> = {
    last_1_month: createScopeAcc(),
    last_1_year: createScopeAcc(),
    last_5_years: createScopeAcc(),
    all_time: createScopeAcc(),
  }
  const windowStarts: Record<TimeWindowKey, number> = {
    last_1_month: windowStartMs('last_1_month', maxForWindows),
    last_1_year: windowStartMs('last_1_year', maxForWindows),
    last_5_years: windowStartMs('last_5_years', maxForWindows),
    all_time: windowStartMs('all_time', maxForWindows),
  }

  const yearAcc: Record<string, ScopeAcc> = {}

  // Monthly timeline tracking (flushed on month change)
  const monthlyTimeline: MonthlyTimelinePoint[] = []
  let curMonthKey = ''
  let curMonthYear = ''
  let curMonthLabel = ''
  let curMonthMs = 0
  let curMonthPlays = 0
  let curMonthSkips = 0
  let curMonthShuffle = 0
  const curMonthArtists = new Map<string, { name: string; ms: number }>()
  const curMonthSongs = new Set<string>()

  const flushMonth = () => {
    if (!curMonthKey) return
    let topArtist = '—'
    let topArtistMs = 0
    for (const a of curMonthArtists.values()) {
      if (a.ms > topArtistMs) {
        topArtistMs = a.ms
        topArtist = a.name
      }
    }
    monthlyTimeline.push({
      monthKey: curMonthKey,
      year: curMonthYear,
      label: curMonthLabel,
      msPlayed: curMonthMs,
      playCount: curMonthPlays,
      uniqueArtists: curMonthArtists.size,
      uniqueSongs: curMonthSongs.size,
      skipRate: curMonthPlays > 0 ? curMonthSkips / curMonthPlays : 0,
      shuffleRate: curMonthPlays > 0 ? curMonthShuffle / curMonthPlays : 0,
      topArtist,
      topArtistMs,
    })
  }

  // Circadian & weekly accumulators
  const byHour: HourlyBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: formatHourLabel(hour),
    msPlayed: 0,
    playCount: 0,
  }))
  const byWeekday: WeekdayBucket[] = Array.from({ length: 7 }, (_, day) => ({
    day,
    label: WEEKDAY_NAMES[day],
    shortLabel: WEEKDAY_SHORT[day],
    msPlayed: 0,
    playCount: 0,
  }))
  const heatmap: { msPlayed: number; playCount: number }[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => ({ msPlayed: 0, playCount: 0 })),
  )
  let weekdayMs = 0
  let weekendMs = 0

  // Habit rates & reason counters
  let totalMusicMsPlayed = 0
  let totalMusicPlays = 0
  let totalSkips = 0
  let totalCompleted = 0
  let totalShuffle = 0
  let totalOffline = 0
  let totalIncognito = 0
  const startReasonCounts = new Map<StartReasonCategory, number>()
  const endReasonCounts = new Map<EndReasonCategory, number>()

  // Platform & country accumulators
  const platformAcc = new Map<
    PlatformCategory,
    { msPlayed: number; playCount: number; rawDevices: Map<string, { playCount: number; msPlayed: number }> }
  >()
  const platformYearly = new Map<string, Record<PlatformCategory, number>>()
  const countryAcc = new Map<
    string,
    { msPlayed: number; playCount: number; years: Set<string>; minYear: string; maxYear: string }
  >()

  // Streak, peak day & continuous session tracking
  let longestStreak: StreakRecord | null = null
  let streakStartDay = ''
  let prevDayKey = ''
  let prevDayNum = -1
  let streakCount = 0

  let peakDay: PeakDayRecord | null = null
  let curDayKey = ''
  let curDayMs = 0
  let curDayPlays = 0
  const curDayArtists = new Map<string, { name: string; ms: number }>()

  const flushDay = () => {
    if (!curDayKey) return
    if (!peakDay || curDayMs > peakDay.msPlayed) {
      let topArtist = '—'
      let topMs = -1
      for (const a of curDayArtists.values()) {
        if (a.ms > topMs) {
          topMs = a.ms
          topArtist = a.name
        }
      }
      peakDay = {
        date: curDayKey,
        msPlayed: curDayMs,
        playCount: curDayPlays,
        topArtist,
      }
    }
  }

  const SESSION_GAP_MS = 30 * 60 * 1000
  let longestSession: PeakSessionRecord | null = null
  let sessStartMs = 0
  let sessEndMs = 0
  let sessDurationMs = 0
  let sessPlays = 0
  const sessArtists = new Map<string, { name: string; ms: number }>()

  const flushSession = () => {
    if (sessPlays === 0) return
    if (!longestSession || sessDurationMs > longestSession.durationMs) {
      let topArtist = '—'
      let topMs = -1
      for (const a of sessArtists.values()) {
        if (a.ms > topMs) {
          topMs = a.ms
          topArtist = a.name
        }
      }
      longestSession = {
        startTsMs: sessStartMs,
        endTsMs: sessEndMs,
        durationMs: sessDurationMs,
        playCount: sessPlays,
        topArtist,
      }
    }
  }

  for (const s of sorted) {
    const { yearStr, monthIdx, monthKey, dayKey, hour, weekday } = getDateParts(s.tsMs, useUtc)
    if (!yearAcc[yearStr]) yearAcc[yearStr] = createScopeAcc()

    const song = songIdentity(s)
    const album = albumIdentity(s)
    const artist = artistIdentity(s)

    totalMusicMsPlayed += s.msPlayed
    totalMusicPlays += 1
    if (s.skipped) totalSkips += 1
    if (s.completed) totalCompleted += 1
    if (s.shuffle) totalShuffle += 1
    if (s.offline) totalOffline += 1
    if (s.incognito) totalIncognito += 1

    startReasonCounts.set(s.reasonStart, (startReasonCounts.get(s.reasonStart) ?? 0) + 1)
    endReasonCounts.set(s.reasonEnd, (endReasonCounts.get(s.reasonEnd) ?? 0) + 1)

    upsertScope(yearAcc[yearStr], dayKey, song, album, artist, s)
    for (const wk of windowKeys) {
      if (s.tsMs >= windowStarts[wk]) {
        upsertScope(windowAcc[wk], dayKey, song, album, artist, s)
      }
    }

    // Monthly timeline
    if (monthKey !== curMonthKey) {
      flushMonth()
      curMonthKey = monthKey
      curMonthYear = yearStr
      curMonthLabel = `${MONTH_NAMES[monthIdx]} ${yearStr}`
      curMonthMs = 0
      curMonthPlays = 0
      curMonthSkips = 0
      curMonthShuffle = 0
      curMonthArtists.clear()
      curMonthSongs.clear()
    }
    curMonthMs += s.msPlayed
    curMonthPlays += 1
    if (s.skipped) curMonthSkips += 1
    if (s.shuffle) curMonthShuffle += 1
    curMonthSongs.add(song.key)
    const prevMa = curMonthArtists.get(artist.key)
    if (prevMa) prevMa.ms += s.msPlayed
    else curMonthArtists.set(artist.key, { name: artist.title, ms: s.msPlayed })

    // Circadian & weekly
    byHour[hour].msPlayed += s.msPlayed
    byHour[hour].playCount += 1
    byWeekday[weekday].msPlayed += s.msPlayed
    byWeekday[weekday].playCount += 1
    heatmap[weekday][hour].msPlayed += s.msPlayed
    heatmap[weekday][hour].playCount += 1
    if (weekday >= 5) weekendMs += s.msPlayed
    else weekdayMs += s.msPlayed

    // Streaks & Peak Day
    if (dayKey !== curDayKey) {
      flushDay()
      curDayKey = dayKey
      curDayMs = 0
      curDayPlays = 0
      curDayArtists.clear()

      const dNum = dayNumberFromKey(dayKey)
      if (prevDayNum !== -1 && dNum === prevDayNum + 1) {
        streakCount += 1
      } else {
        streakStartDay = dayKey
        streakCount = 1
      }
      prevDayNum = dNum
      prevDayKey = dayKey
      if (!longestStreak || streakCount > longestStreak.days) {
        longestStreak = {
          days: streakCount,
          startDate: streakStartDay,
          endDate: prevDayKey,
        }
      }
    }
    curDayMs += s.msPlayed
    curDayPlays += 1
    const prevDa = curDayArtists.get(artist.key)
    if (prevDa) prevDa.ms += s.msPlayed
    else curDayArtists.set(artist.key, { name: artist.title, ms: s.msPlayed })

    // Continuous Session (> 30m gap between stream end and next stream start starts a new session)
    if (sessPlays === 0) {
      sessStartMs = s.tsMs
      sessEndMs = s.tsMs + s.msPlayed
      sessDurationMs = s.msPlayed
      sessPlays = 1
      sessArtists.set(artist.key, { name: artist.title, ms: s.msPlayed })
    } else if (s.tsMs - sessEndMs <= SESSION_GAP_MS) {
      sessEndMs = Math.max(sessEndMs, s.tsMs + s.msPlayed)
      sessDurationMs += s.msPlayed
      sessPlays += 1
      const prevSa = sessArtists.get(artist.key)
      if (prevSa) prevSa.ms += s.msPlayed
      else sessArtists.set(artist.key, { name: artist.title, ms: s.msPlayed })
    } else {
      flushSession()
      sessStartMs = s.tsMs
      sessEndMs = s.tsMs + s.msPlayed
      sessDurationMs = s.msPlayed
      sessPlays = 1
      sessArtists.clear()
      sessArtists.set(artist.key, { name: artist.title, ms: s.msPlayed })
    }

    // Platforms
    let pItem = platformAcc.get(s.platformCategory)
    if (!pItem) {
      pItem = { msPlayed: 0, playCount: 0, rawDevices: new Map() }
      platformAcc.set(s.platformCategory, pItem)
    }
    pItem.msPlayed += s.msPlayed
    pItem.playCount += 1
    const rawDev = pItem.rawDevices.get(s.platformRaw)
    if (rawDev) {
      rawDev.playCount += 1
      rawDev.msPlayed += s.msPlayed
    } else {
      pItem.rawDevices.set(s.platformRaw, { playCount: 1, msPlayed: s.msPlayed })
    }

    let py = platformYearly.get(yearStr)
    if (!py) {
      py = {
        ios: 0,
        macos: 0,
        windows: 0,
        android: 0,
        web: 0,
        smart_speaker: 0,
        tv_console: 0,
        linux: 0,
        other: 0,
      }
      platformYearly.set(yearStr, py)
    }
    py[s.platformCategory] += s.msPlayed

    // Countries
    if (s.country) {
      let cItem = countryAcc.get(s.country)
      if (!cItem) {
        cItem = {
          msPlayed: 0,
          playCount: 0,
          years: new Set([yearStr]),
          minYear: yearStr,
          maxYear: yearStr,
        }
        countryAcc.set(s.country, cItem)
      } else {
        cItem.years.add(yearStr)
        if (yearStr < cItem.minYear) cItem.minYear = yearStr
        if (yearStr > cItem.maxYear) cItem.maxYear = yearStr
      }
      cItem.msPlayed += s.msPlayed
      cItem.playCount += 1
    }
  }

  flushMonth()
  flushDay()
  flushSession()

  // Build windowed & yearly buckets
  const windows: SummaryResult['windows'] = {
    last_1_month: toScopeBucket(windowAcc.last_1_month, topN),
    last_1_year: toScopeBucket(windowAcc.last_1_year, topN),
    last_5_years: toScopeBucket(windowAcc.last_5_years, topN),
    all_time: toScopeBucket(windowAcc.all_time, topN),
  }

  const yearly: SummaryResult['yearly'] = {}
  const sortedYearsAsc = Object.keys(yearAcc).sort((a, b) => Number(a) - Number(b))
  for (const y of sortedYearsAsc) {
    yearly[y] = toScopeBucket(yearAcc[y], topN)
  }

  // Attach yearlyMs sparkline data to all-time top entities
  const attachYearlyMs = (entities: TopEntity[], selector: (acc: ScopeAcc) => Map<string, EntityAcc>) => {
    for (const ent of entities) {
      const ym: Record<string, number> = {}
      for (const y of sortedYearsAsc) {
        const hit = selector(yearAcc[y]).get(ent.key)
        if (hit && hit.msPlayed > 0) ym[y] = hit.msPlayed
      }
      ent.yearlyMs = ym
    }
  }
  attachYearlyMs(windows.all_time.songs, (a) => a.songs)
  attachYearlyMs(windows.all_time.albums, (a) => a.albums)
  attachYearlyMs(windows.all_time.artists, (a) => a.artists)

  // Yearly trends + Discovery vs Comfort
  const seenArtists = new Set<string>()
  const seenSongs = new Set<string>()
  const yearlyTrends: YearlyTrendPoint[] = []

  for (const y of sortedYearsAsc) {
    const acc = yearAcc[y]
    const bucket = yearly[y]
    let newArtists = 0
    for (const k of acc.artists.keys()) {
      if (!seenArtists.has(k)) {
        newArtists += 1
        seenArtists.add(k)
      }
    }
    let newSongs = 0
    for (const k of acc.songs.keys()) {
      if (!seenSongs.has(k)) {
        newSongs += 1
        seenSongs.add(k)
      }
    }

    const topA = bucket.artists[0]
    const topS = bucket.songs[0]
    const topAlb = bucket.albums[0]
    const activeDays = acc.days.size

    yearlyTrends.push({
      year: y,
      msPlayed: acc.totalMsPlayed,
      playCount: acc.totalPlays,
      activeDays,
      avgMinutesPerActiveDay: activeDays > 0 ? acc.totalMsPlayed / 60_000 / activeDays : 0,
      uniqueArtists: acc.artists.size,
      uniqueSongs: acc.songs.size,
      uniqueAlbums: acc.albums.size,
      newArtists,
      returningArtists: Math.max(0, acc.artists.size - newArtists),
      newSongs,
      returningSongs: Math.max(0, acc.songs.size - newSongs),
      skipRate: acc.totalPlays > 0 ? acc.skipCount / acc.totalPlays : 0,
      completionRate: acc.totalPlays > 0 ? acc.completedCount / acc.totalPlays : 0,
      shuffleRate: acc.totalPlays > 0 ? acc.shuffleCount / acc.totalPlays : 0,
      offlineRate: acc.totalPlays > 0 ? acc.offlineCount / acc.totalPlays : 0,
      topArtist: topA?.title ?? '—',
      topArtistMs: topA?.msPlayed ?? 0,
      topSong: topS?.title ?? '—',
      topSongArtist: topS?.subtitle ?? '',
      topSongMs: topS?.msPlayed ?? 0,
      topAlbum: topAlb?.title ?? '—',
      topAlbumArtist: topAlb?.subtitle ?? '',
      topAlbumMs: topAlb?.msPlayed ?? 0,
    })
  }

  // Top 15 artists timeline across years
  const topArtistsTimeline: ArtistTimelineSeries[] = windows.all_time.artists.slice(0, 15).map((a) => ({
    key: a.key,
    name: a.title,
    totalMs: a.msPlayed,
    totalPlays: a.playCount,
    yearlyMs: a.yearlyMs ?? {},
  }))

  // Loyalty highlights (songs with >= 10 plays)
  const loyaltyPool: LoyaltyHighlight[] = []
  for (const [key, acc] of windowAcc.all_time.songs.entries()) {
    if (acc.playCount < 10) continue
    loyaltyPool.push({
      key,
      title: acc.title,
      subtitle: acc.subtitle,
      albumName: acc.albumName,
      playCount: acc.playCount,
      skipCount: acc.skipCount,
      completedCount: acc.completedCount,
      skipRate: acc.skipCount / acc.playCount,
      msPlayed: acc.msPlayed,
    })
  }
  const mostSkippedSongs = [...loyaltyPool]
    .filter((s) => s.skipCount > 0)
    .sort((a, b) => b.skipRate - a.skipRate || b.skipCount - a.skipCount)
    .slice(0, 8)
  const neverSkippedSongs = [...loyaltyPool]
    .sort((a, b) => a.skipRate - b.skipRate || b.playCount - a.playCount || b.msPlayed - a.msPlayed)
    .slice(0, 8)

  const startReasons: ReasonBreakdownItem[] = Array.from(startReasonCounts.entries())
    .map(([key, count]) => ({
      key,
      label: START_REASON_LABELS[key],
      count,
      share: totalMusicPlays > 0 ? count / totalMusicPlays : 0,
    }))
    .sort((a, b) => b.count - a.count)

  const endReasons: ReasonBreakdownItem[] = Array.from(endReasonCounts.entries())
    .map(([key, count]) => ({
      key,
      label: END_REASON_LABELS[key],
      count,
      share: totalMusicPlays > 0 ? count / totalMusicPlays : 0,
    }))
    .sort((a, b) => b.count - a.count)

  const totalSpanDays =
    minTsMs !== null && maxTsMs !== null
      ? Math.max(1, Math.floor((maxTsMs - minTsMs) / 86_400_000) + 1)
      : 0

  const habits: ListeningHabits = {
    byHour,
    byWeekday,
    heatmap,
    chronotype: classifyChronotype(byHour),
    weekdayMs,
    weekendMs,
    activeDays: windowAcc.all_time.days.size,
    totalSpanDays,
    longestStreak,
    peakDay,
    longestSession,
    shuffleRate: totalMusicPlays > 0 ? totalShuffle / totalMusicPlays : 0,
    skipRate: totalMusicPlays > 0 ? totalSkips / totalMusicPlays : 0,
    completionRate: totalMusicPlays > 0 ? totalCompleted / totalMusicPlays : 0,
    offlineRate: totalMusicPlays > 0 ? totalOffline / totalMusicPlays : 0,
    incognitoCount: totalIncognito,
    incognitoRate: totalMusicPlays > 0 ? totalIncognito / totalMusicPlays : 0,
    avgPlayMs: totalMusicPlays > 0 ? totalMusicMsPlayed / totalMusicPlays : 0,
    startReasons,
    endReasons,
    mostSkippedSongs,
    neverSkippedSongs,
  }

  const platforms: PlatformSummaryItem[] = Array.from(platformAcc.entries())
    .map(([category, acc]) => ({
      category,
      label: PLATFORM_LABELS[category],
      msPlayed: acc.msPlayed,
      playCount: acc.playCount,
      share: totalMusicMsPlayed > 0 ? acc.msPlayed / totalMusicMsPlayed : 0,
      topDevices: Array.from(acc.rawDevices.entries())
        .map(([name, stats]) => ({ name, ...stats }))
        .sort((a, b) => b.msPlayed - a.msPlayed)
        .slice(0, 3),
    }))
    .sort((a, b) => b.msPlayed - a.msPlayed)

  const platformTrends: PlatformYearlyPoint[] = sortedYearsAsc.map((y) => {
    const py = platformYearly.get(y)!
    const row: Record<string, string | number> = { year: y }
    for (const cat of PLATFORM_CATEGORIES) {
      row[cat] = Math.round((py[cat] ?? 0) / 3_600_000)
    }
    return row as PlatformYearlyPoint
  })

  const countries: CountrySummaryItem[] = Array.from(countryAcc.entries())
    .map(([code, acc]) => ({
      code,
      name: getCountryDisplayName(code),
      msPlayed: acc.msPlayed,
      playCount: acc.playCount,
      share: totalMusicMsPlayed > 0 ? acc.msPlayed / totalMusicMsPlayed : 0,
      firstYear: acc.minYear,
      lastYear: acc.maxYear,
      activeYears: acc.years.size,
    }))
    .sort((a, b) => b.msPlayed - a.msPlayed)

  // Non-music summary
  let podcastPlays = 0
  let podcastMsPlayed = 0
  let audiobookPlays = 0
  let audiobookMsPlayed = 0
  let videoPlays = 0
  let videoMsPlayed = 0
  const podcastShows = new Map<string, { playCount: number; msPlayed: number }>()

  for (const nm of nonMusicStreams) {
    if (nm.kind === 'podcast') {
      podcastPlays += 1
      podcastMsPlayed += nm.msPlayed
      const prev = podcastShows.get(nm.showName)
      if (prev) {
        prev.playCount += 1
        prev.msPlayed += nm.msPlayed
      } else {
        podcastShows.set(nm.showName, { playCount: 1, msPlayed: nm.msPlayed })
      }
    } else if (nm.kind === 'audiobook') {
      audiobookPlays += 1
      audiobookMsPlayed += nm.msPlayed
    } else if (nm.kind === 'video') {
      videoPlays += 1
      videoMsPlayed += nm.msPlayed
    }
  }

  const nonMusic: NonMusicSummary = {
    podcastPlays,
    podcastMsPlayed,
    uniqueShows: podcastShows.size,
    audiobookPlays,
    audiobookMsPlayed,
    videoPlays,
    videoMsPlayed,
    topPodcastShows: Array.from(podcastShows.entries())
      .map(([name, stats]) => ({ name, ...stats }))
      .sort((a, b) => b.msPlayed - a.msPlayed)
      .slice(0, 10),
  }

  return {
    generatedAtTsMs,
    minTsMs,
    maxTsMs,
    sourceLabel,
    parsedFilesCount,
    totalMusicMsPlayed,
    totalMusicPlays,
    uniqueSongs: windowAcc.all_time.songs.size,
    uniqueAlbums: windowAcc.all_time.albums.size,
    uniqueArtists: windowAcc.all_time.artists.size,
    windows,
    yearly,
    monthlyTimeline,
    yearlyTrends,
    topArtistsTimeline,
    habits,
    platforms,
    platformTrends,
    countries,
    nonMusic,
  }
}
