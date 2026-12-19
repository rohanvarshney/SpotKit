// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import {
  type CSSProperties,
  type SyntheticEvent,
  Fragment,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { applyFallbackImageOnError } from '../../../shared/demoArtwork'
import freehandSignatureUrl from '../assets/freehand-signature-3.png'
import brandLogoUrl from '../assets/logo-transparent.png'
import {
  buildRankedArtists,
  DEFAULT_WEIGHTS,
  scoreAndFilterAlbums,
  sortRankedArtists,
} from '../lib/albumScorer'
import {
  buildArtistGroups,
  buildDefaultArtistTierMap,
  downloadImageBlob,
  downloadShareImage,
  isMobileSaveToPhotosDevice,
  shareImageFile,
  TIER_LETTER_LIST,
  type ArtistExportMode,
  type ArtistGroupSummary,
  type CustomArtistTierMap,
  type MobileSavePreviewData,
  type TierLetter,
} from '../lib/shareImageExporter'
import type {
  ArtistSortMode,
  FilterAndSortOptions,
  RankedArtist,
  RankingMode,
  RawLibraryDataset,
  ScoredAlbum,
  ScoringWeights,
  SpotifyTrackFull,
  TopTrackTimeRange,
  UserTopTrackEntry,
} from '../types/spotify'

interface DashboardViewProps {
  dataset: RawLibraryDataset
  onLogout: () => void
  onStartDemo?: () => void
  onConnectRealSpotify: () => void
  onRefreshLibrary?: () => void
  onHydrateAlbum?: (albumId: string) => Promise<void>
  onHydrateArtistImages?: (artistIds: string[]) => Promise<void>
}

function formatSyncAge(iso?: string): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ''
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000))
  if (diffMin < 1) return 'Synced just now • 24h cache'
  if (diffMin < 60) return `Synced ${diffMin}m ago • 24h cache`
  const diffHr = Math.floor(diffMin / 60)
  return `Synced ${diffHr}h ago • 24h cache`
}

function formatDuration(ms: number): string {
  const totalSec = Math.round(ms / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

function handleAlbumCoverError(
  e: SyntheticEvent<HTMLImageElement>,
  fallbackCoverUrl?: string,
) {
  applyFallbackImageOnError(e.currentTarget, fallbackCoverUrl)
}

function formatDateShort(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

const RANGE_LABELS: Record<string, string> = {
  short_term: '4w',
  medium_term: '6m',
  long_term: 'All-time',
}

type SongFilterChip =
  | 'all'
  | 'evergreen'
  | 'active'
  | 'archive'
  | 'fresh'
  | 'climbers'
  | 'unliked'

const TOP_SONG_WINDOWS: {
  id: TopTrackTimeRange
  label: string
  shortLabel: string
  subtitle: string
  narrative: string
}[] = [
  {
    id: 'long_term',
    label: 'All-Time',
    shortLabel: 'All-Time',
    subtitle: 'Several years of listening',
    narrative:
      'Your enduring favorites — see which all-time tracks are still spinning today.',
  },
  {
    id: 'medium_term',
    label: 'Last 6 Months',
    shortLabel: '6 Months',
    subtitle: 'Roughly past 180 days',
    narrative:
      'Your recent era — see what climbed from All-Time and what carried into the last 4 weeks.',
  },
  {
    id: 'short_term',
    label: 'Last 4 Weeks',
    shortLabel: '4 Weeks',
    subtitle: 'Past ~28 days of listening',
    narrative:
      'What is dominating right now — track fresh arrivals, climbers, and all-time staples.',
  },
]

function extractReleaseYear(releaseDate?: string): number | null {
  if (!releaseDate) return null
  const match = /^(\d{4})/.exec(releaseDate.trim())
  if (!match) return null
  const year = Number(match[1])
  if (!Number.isFinite(year) || year < 1900 || year > 2100) return null
  return year
}

interface RankedSongItem {
  entry: UserTopTrackEntry
  rank: number
  track: SpotifyTrackFull | undefined
  isLiked: boolean
  releaseYear: number | null
  isEvergreen: boolean
}

interface SongWindowData {
  countsByRange: Record<TopTrackTimeRange, number>
  rankedSongs: RankedSongItem[]
  total: number
  evergreenCount: number
  stillInRotationCount: number
  allTimeOnlyCount: number
  holdingInto4wCount: number
  fromAllTimeCount: number
  newVsAllTimeCount: number
  freshArrivalsCount: number
  climbersCount: number
  topArtistName: string | null
  topArtistCount: number
  uniqueArtistCount: number
  medianYear: number | null
  minYear: number | null
  maxYear: number | null
  likedCount: number
  unlikedCount: number
}

interface InfoTooltipProps {
  title: string
  body: string
}

function InfoTooltip({ title, body }: InfoTooltipProps) {
  return (
    <span className="infoTooltipWrap" tabIndex={0} aria-label={`${title}: ${body}`}>
      <span className="infoIcon" aria-hidden="true">
        i
      </span>
      <span className="infoPopover" role="tooltip">
        <strong className="infoPopoverTitle">{title}</strong>
        <span className="infoPopoverBody">{body}</span>
      </span>
    </span>
  )
}

export const MIN_GRID_COLUMNS = 4
export const MAX_GRID_COLUMNS = 12
export const DEFAULT_GRID_COLUMNS = 4

export function DashboardView({
  dataset,
  onLogout,
  onStartDemo,
  onConnectRealSpotify,
  onRefreshLibrary,
  onHydrateAlbum,
  onHydrateArtistImages,
}: DashboardViewProps) {
  const [rankingMode, setRankingMode] = useState<RankingMode>('weighted')
  const [customWeights, setCustomWeights] =
    useState<ScoringWeights>(DEFAULT_WEIGHTS)
  const minTotalTracks = 5
  const minLikedTracks = 2
  const fullAlbumsOnly = true
  const deduplicateEditions = true
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [topSection, setTopSection] = useState<'albums' | 'artists' | 'songs'>(
    'albums',
  )
  const [albumViewLayout, setAlbumViewLayout] = useState<
    'grid' | 'list' | 'tier'
  >('grid')
  const viewLayout: 'grid' | 'list' | 'tier' | 'artist' =
    topSection === 'artists' ? 'artist' : albumViewLayout
  const topTracksCount = useMemo(
    () => Object.keys(dataset.topTracksMap).length,
    [dataset.topTracksMap],
  )
  const [gridColumns, setGridColumns] = useState<number>(DEFAULT_GRID_COLUMNS)
  const [gradeBasedTiering, setGradeBasedTiering] = useState<boolean>(false)
  const [selectedArtistKey, setSelectedArtistKey] = useState<string | null>(
    null,
  )
  const [artistFilterQuery, setArtistFilterQuery] = useState<string>('')
  const [artistSortMode, setArtistSortMode] =
    useState<ArtistSortMode>('liked_songs')
  const [visibleArtistCount, setVisibleArtistCount] = useState<number>(60)
  const [artistDetailTab, setArtistDetailTab] = useState<'songs' | 'albums'>(
    'songs',
  )
  const [isArtistDownloadModalOpen, setIsArtistDownloadModalOpen] =
    useState<boolean>(false)
  const [artistDownloadModalMode, setArtistDownloadModalMode] =
    useState<ArtistExportMode>('cards')
  const [customArtistTiers, setCustomArtistTiers] =
    useState<CustomArtistTierMap | null>(null)
  const [expandedAlbumKey, setExpandedAlbumKey] = useState<string | null>(null)
  const [trackFilter, setTrackFilter] = useState<'all' | 'liked' | 'missing'>(
    'all',
  )
  const [hydratingAlbumId, setHydratingAlbumId] = useState<string | null>(null)
  const [isExportingImage, setIsExportingImage] = useState<boolean>(false)
  const isMobileDevice = useMemo(() => isMobileSaveToPhotosDevice(), [])
  const [mobileSavePreview, setMobileSavePreview] =
    useState<MobileSavePreviewData | null>(null)
  const [songTimeRange, setSongTimeRange] =
    useState<TopTrackTimeRange>('long_term')
  const [songFilterChip, setSongFilterChip] = useState<SongFilterChip>('all')

  const handleSelectSongTimeRange = (next: TopTrackTimeRange) => {
    setSongTimeRange(next)
    setSongFilterChip('all')
  }

  const activeSongWindowMeta =
    TOP_SONG_WINDOWS.find((w) => w.id === songTimeRange) ?? TOP_SONG_WINDOWS[0]

  const songWindowData: SongWindowData = useMemo(() => {
    const byId = new Map<string, SpotifyTrackFull>()
    const likedIds = new Set<string>()
    for (const item of dataset.savedTracks) {
      if (!item.track?.id) continue
      likedIds.add(item.track.id)
      byId.set(item.track.id, item.track)
    }

    const countsByRange: Record<TopTrackTimeRange, number> = {
      long_term: 0,
      medium_term: 0,
      short_term: 0,
    }
    for (const entry of Object.values(dataset.topTracksMap)) {
      for (const r of entry.ranges) {
        countsByRange[r] += 1
      }
    }

    const rankedSongs: RankedSongItem[] = []
    for (const entry of Object.values(dataset.topTracksMap)) {
      if (!entry.ranges.includes(songTimeRange)) continue
      const rank = entry.rankByRange?.[songTimeRange] ?? entry.bestRank
      const track = entry.track ?? byId.get(entry.trackId)
      const isLiked = likedIds.has(entry.trackId)
      const releaseYear = extractReleaseYear(track?.album.release_date)
      const isEvergreen =
        entry.ranges.includes('long_term') &&
        entry.ranges.includes('medium_term') &&
        entry.ranges.includes('short_term')
      rankedSongs.push({
        entry,
        rank,
        track,
        isLiked,
        releaseYear,
        isEvergreen,
      })
    }

    rankedSongs.sort((a, b) => a.rank - b.rank)

    const total = rankedSongs.length
    let evergreenCount = 0
    let stillInRotationCount = 0
    let holdingInto4wCount = 0
    let fromAllTimeCount = 0
    let freshArrivalsCount = 0
    let climbersCount = 0
    let likedCount = 0
    const years: number[] = []
    const artistStats = new Map<
      string,
      { displayName: string; count: number; bestRank: number }
    >()

    for (const item of rankedSongs) {
      const { entry, rank, track, isLiked, releaseYear, isEvergreen } = item
      if (isEvergreen) evergreenCount += 1
      if (
        entry.ranges.includes('medium_term') ||
        entry.ranges.includes('short_term')
      ) {
        stillInRotationCount += 1
      }
      if (entry.ranges.includes('short_term')) {
        holdingInto4wCount += 1
      }
      if (entry.ranges.includes('long_term')) {
        fromAllTimeCount += 1
      }
      if (
        !entry.ranges.includes('medium_term') &&
        !entry.ranges.includes('long_term')
      ) {
        freshArrivalsCount += 1
      }
      const prevRank =
        entry.rankByRange?.medium_term ?? entry.rankByRange?.long_term
      if (prevRank !== undefined && prevRank > rank) {
        climbersCount += 1
      }
      if (isLiked) likedCount += 1
      if (releaseYear !== null) years.push(releaseYear)

      const rawArtist =
        track?.artists[0]?.name || entry.primaryArtistName || ''
      const artistKey = rawArtist.trim().toLowerCase()
      if (artistKey) {
        const prev = artistStats.get(artistKey)
        if (!prev) {
          artistStats.set(artistKey, {
            displayName: rawArtist.trim(),
            count: 1,
            bestRank: rank,
          })
        } else {
          prev.count += 1
          if (rank < prev.bestRank) prev.bestRank = rank
        }
      }
    }

    const sortedArtists = Array.from(artistStats.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count
      return a.bestRank - b.bestRank
    })
    const topArtist = sortedArtists[0] ?? null

    years.sort((a, b) => a - b)
    const medianYear =
      years.length > 0 ? years[Math.floor(years.length / 2)] : null
    const minYear = years.length > 0 ? years[0] : null
    const maxYear = years.length > 0 ? years[years.length - 1] : null

    return {
      countsByRange,
      rankedSongs,
      total,
      evergreenCount,
      stillInRotationCount,
      allTimeOnlyCount: Math.max(0, total - stillInRotationCount),
      holdingInto4wCount,
      fromAllTimeCount,
      newVsAllTimeCount: Math.max(0, total - fromAllTimeCount),
      freshArrivalsCount,
      climbersCount,
      topArtistName: topArtist?.displayName ?? null,
      topArtistCount: topArtist?.count ?? 0,
      uniqueArtistCount: artistStats.size,
      medianYear,
      minYear,
      maxYear,
      likedCount,
      unlikedCount: Math.max(0, total - likedCount),
    }
  }, [dataset.topTracksMap, dataset.savedTracks, songTimeRange])

  const options: FilterAndSortOptions = useMemo(
    () => ({
      rankingMode,
      customWeights,
      minTotalTracks,
      minLikedTracks,
      fullAlbumsOnly,
      deduplicateEditions,
      searchQuery,
    }),
    [
      rankingMode,
      customWeights,
      minTotalTracks,
      minLikedTracks,
      searchQuery,
    ],
  )

  const scoredAlbums = useMemo(
    () => scoreAndFilterAlbums(dataset, options),
    [dataset, options],
  )

  const noSkipCount = useMemo(
    () => scoredAlbums.filter((a) => isNoSkipAlbum(a)).length,
    [scoredAlbums],
  )

  const topBoostedCount = useMemo(
    () => scoredAlbums.filter((a) => a.topTracksCount > 0).length,
    [scoredAlbums],
  )

  const artistGroups = useMemo(
    () => buildArtistGroups(scoredAlbums, dataset.artistImagesMap),
    [scoredAlbums, dataset.artistImagesMap],
  )

  const rankedArtists = useMemo(
    () => buildRankedArtists(dataset, scoredAlbums),
    [dataset, scoredAlbums],
  )

  const filteredRankedArtists = useMemo(
    () => sortRankedArtists(rankedArtists, artistSortMode, artistFilterQuery),
    [rankedArtists, artistSortMode, artistFilterQuery],
  )

  const selectedArtist = useMemo(
    () =>
      selectedArtistKey
        ? (rankedArtists.find((a) => a.artistKey === selectedArtistKey) ?? null)
        : null,
    [rankedArtists, selectedArtistKey],
  )

  const selectedArtistGroup = useMemo(
    () =>
      selectedArtistKey
        ? (artistGroups.find((g) => g.artistKey === selectedArtistKey) ?? null)
        : null,
    [artistGroups, selectedArtistKey],
  )

  const artistsWithTopTracksCount = useMemo(
    () => rankedArtists.filter((a) => a.topTracksCount > 0).length,
    [rankedArtists],
  )

  useEffect(() => {
    setVisibleArtistCount(60)
  }, [artistFilterQuery, artistSortMode])

  useEffect(() => {
    setArtistDetailTab('songs')
  }, [selectedArtistKey])

  const handleWeightChange = (key: keyof ScoringWeights, val: number) => {
    setCustomWeights((prev) => ({
      ...prev,
      [key]: val,
    }))
  }

  const toggleExpandAlbum = (album: ScoredAlbum) => {
    if (expandedAlbumKey === album.key) {
      setExpandedAlbumKey(null)
    } else {
      setExpandedAlbumKey(album.key)
      setTrackFilter('all')
      if (!album.isTracklistComplete && onHydrateAlbum) {
        setHydratingAlbumId(album.albumId)
        onHydrateAlbum(album.albumId)
          .catch(() => {})
          .finally(() => {
            setHydratingAlbumId((prev) =>
              prev === album.albumId ? null : prev,
            )
          })
      }
    }
  }

  const openArtistDownloadModal = (initialMode: ArtistExportMode = 'cards') => {
    if (!selectedArtistGroup) return
    setArtistDownloadModalMode(initialMode)
    setCustomArtistTiers(buildDefaultArtistTierMap(selectedArtistGroup))
    setIsArtistDownloadModalOpen(true)
  }

  const handleExportArtistImage = async (
    mode: ArtistExportMode,
    tiersToUse?: CustomArtistTierMap,
  ) => {
    if (!selectedArtistGroup || isExportingImage) return
    try {
      setIsExportingImage(true)
      const result = await downloadShareImage({
        viewLayout: 'artist',
        albums: scoredAlbums,
        userDisplayName:
          dataset.user.display_name || dataset.user.id || 'Listener',
        totalLikedSongs: dataset.savedTracks.length,
        noSkipCount,
        topBoostedCount,
        rankingMode,
        gradeBasedTiering,
        brandLogoSrc: brandLogoUrl,
        signatureSrc: freehandSignatureUrl,
        artistSummary: selectedArtistGroup,
        artistExportMode: mode,
        customArtistTiers:
          mode === 'custom-tier'
            ? (tiersToUse ?? buildDefaultArtistTierMap(selectedArtistGroup))
            : undefined,
        isDemo: dataset.isDemo,
      })
      setIsArtistDownloadModalOpen(false)
      if (result.delivery === 'preview' && result.preview) {
        setMobileSavePreview(result.preview)
      }
    } finally {
      setIsExportingImage(false)
    }
  }

  const handleDownloadShareImage = async () => {
    if (scoredAlbums.length === 0 || isExportingImage) return
    if (viewLayout === 'artist') {
      openArtistDownloadModal('cards')
      return
    }
    try {
      setIsExportingImage(true)
      const result = await downloadShareImage({
        viewLayout,
        albums: scoredAlbums,
        userDisplayName: dataset.user.display_name || dataset.user.id || 'Listener',
        totalLikedSongs: dataset.savedTracks.length,
        noSkipCount,
        topBoostedCount,
        rankingMode,
        gradeBasedTiering,
        brandLogoSrc: brandLogoUrl,
        signatureSrc: freehandSignatureUrl,
        isDemo: dataset.isDemo,
      })
      if (result.delivery === 'preview' && result.preview) {
        setMobileSavePreview(result.preview)
      }
    } finally {
      setIsExportingImage(false)
    }
  }

  return (
    <div className="dashboardWrap">
      {/* Top-level Section Switcher: Albums, Artists, Songs */}
      <div
        className="topMusicNav"
        role="tablist"
        aria-label="Top Music sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={topSection === 'albums'}
          className={`topMusicTab ${topSection === 'albums' ? 'active' : ''}`}
          onClick={() => {
            setTopSection('albums')
            setExpandedAlbumKey(null)
          }}
        >
          <span className="topMusicTabIcon" aria-hidden="true">
            💿
          </span>
          <span className="topMusicTabBody">
            <span className="topMusicTabTitle">Albums</span>
            <span className="topMusicTabSub">
              Grid, Ranking Table &amp; Tiering
            </span>
          </span>
          <span className="topMusicTabCount">{scoredAlbums.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={topSection === 'artists'}
          className={`topMusicTab ${topSection === 'artists' ? 'active' : ''}`}
          onClick={() => {
            setTopSection('artists')
            setSelectedArtistKey(null)
            setExpandedAlbumKey(null)
          }}
        >
          <span className="topMusicTabIcon" aria-hidden="true">
            🎤
          </span>
          <span className="topMusicTabBody">
            <span className="topMusicTabTitle">Artists</span>
            <span className="topMusicTabSub">
              Liked Songs &amp; Discographies
            </span>
          </span>
          <span className="topMusicTabCount">{rankedArtists.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={topSection === 'songs'}
          className={`topMusicTab ${topSection === 'songs' ? 'active' : ''}`}
          onClick={() => {
            setTopSection('songs')
            setExpandedAlbumKey(null)
          }}
        >
          <span className="topMusicTabIcon" aria-hidden="true">
            🎵
          </span>
          <span className="topMusicTabBody">
            <span className="topMusicTabTitle">Songs</span>
            <span className="topMusicTabSub">
              All-Time, 6 Months &amp; 4 Weeks
            </span>
          </span>
          <span className="topMusicTabCount">{topTracksCount}</span>
        </button>
      </div>

      {/* Top User & Summary Header */}
      <div className="card dashTopCard">
        <div className="dashHeader">
          <div>
            <div className="userBadgeRow">
              <span className="heroBadge">
                {dataset.isDemo ? 'DEMO MODE' : 'SPOTIFY CONNECTED'}
              </span>
              <span className="userName">
                {dataset.user.display_name || dataset.user.id}
              </span>
              {dataset.fetchedAt && (
                <span className="muted" style={{ fontSize: 12 }}>
                  • {formatSyncAge(dataset.fetchedAt)}
                </span>
              )}
            </div>
            <h2 className="dashTitle">
              {topSection === 'songs'
                ? 'Your Top Songs'
                : topSection === 'artists'
                  ? 'Your Top Artists by Liked Songs'
                  : (
                    <>
                      Your Top Albums by Liked Songs
                      <InfoTooltip
                        title="Automatic Album Filters"
                        body="Full Albums Only (excludes Singles/EPs) and Merge Deluxe & Remastered Editions are both enabled automatically so your album rankings stay focused on complete releases without duplicate editions."
                      />
                    </>
                  )}
            </h2>
            <p className="muted">
              {topSection === 'songs'
                ? activeSongWindowMeta.narrative
                : topSection === 'artists'
                  ? "Ranked by how many songs you've liked from each artist across your entire Spotify library. Click any artist to explore their liked songs and albums."
                  : 'Ranked by proportion of liked tracks, album depth, and your most played Spotify Top Tracks. Click any album to inspect liked vs. unliked songs.'}
            </p>
          </div>
          <div className="dashActions">
            {!dataset.isDemo && onStartDemo && (
              <button
                type="button"
                className="button demoBtn small"
                onClick={onStartDemo}
                title="Preview Top Music with a mock library — your Spotify session and cache are not touched"
              >
                ▶ Try Interactive Demo
              </button>
            )}
            {dataset.isDemo && (
              <button
                type="button"
                className="button spotifyBtn small"
                onClick={onConnectRealSpotify}
              >
                Connect Real Spotify
              </button>
            )}
            {onRefreshLibrary && (
              <button
                type="button"
                className="button small"
                onClick={onRefreshLibrary}
                title={
                  dataset.isDemo
                    ? 'Replay the 5-stage library sync animation and reset demo state'
                    : 'Force a fresh sync of your Liked Songs and Top Tracks from Spotify'
                }
              >
                ↻ Refresh Library
              </button>
            )}
            <button
              type="button"
              className="button secondary small"
              onClick={onLogout}
            >
              {dataset.isDemo ? '← Exit Demo' : 'Disconnect'}
            </button>
          </div>
        </div>

        {/* Promoted Time Window Switcher (Songs) */}
        {topSection === 'songs' && (
          <div className="songsWindowBar">
            <div
              className="segmented"
              role="tablist"
              aria-label="Spotify time window"
            >
              {TOP_SONG_WINDOWS.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  role="tab"
                  aria-selected={songTimeRange === w.id}
                  className={`segBtn ${songTimeRange === w.id ? 'active' : ''}`}
                  onClick={() => handleSelectSongTimeRange(w.id)}
                >
                  {w.label} ({songWindowData.countsByRange[w.id]})
                </button>
              ))}
            </div>
            <div className="songsWindowMeta">
              <span className="songsWindowDot" aria-hidden="true" />
              <span>
                <strong>{activeSongWindowMeta.label}</strong> (
                {activeSongWindowMeta.subtitle})
              </span>
              <InfoTooltip
                title="Spotify Top Tracks Time Windows"
                body="Spotify computes your Top 50 most-streamed tracks across three windows: All-Time (several years), Last 6 Months, and Last 4 Weeks. Switching windows recalculates every stat and trajectory badge below."
              />
            </div>
          </div>
        )}

        {/* Summary KPI Strip */}
        {topSection === 'songs' ? (
          <div className="kpiGrid">
            <div className="kpiCard">
              <div className="kpiValue accentGreen">
                {songWindowData.total === 0
                  ? '0'
                  : songTimeRange === 'long_term'
                    ? `${songWindowData.stillInRotationCount} / ${songWindowData.total}`
                    : songTimeRange === 'medium_term'
                      ? `${songWindowData.holdingInto4wCount} / ${songWindowData.total}`
                      : `${songWindowData.freshArrivalsCount} / ${songWindowData.total}`}
              </div>
              <div className="kpiLabel">
                {songTimeRange === 'long_term' ? (
                  <>
                    Still in Rotation
                    <InfoTooltip
                      title="Still in Rotation"
                      body="All-Time Top 50 tracks that also appear in your Last 6 Months or Last 4 Weeks."
                    />
                  </>
                ) : songTimeRange === 'medium_term' ? (
                  <>
                    Holding into 4 Weeks
                    <InfoTooltip
                      title="Holding into 4 Weeks"
                      body="Last 6 Months tracks that remain in your Last 4 Weeks Top 50."
                    />
                  </>
                ) : (
                  <>
                    Fresh Arrivals
                    <InfoTooltip
                      title="Fresh Arrivals"
                      body="Tracks in your Last 4 Weeks Top 50 that did not appear in Last 6 Months or All-Time."
                    />
                  </>
                )}
              </div>
              <div className="kpiSub">
                {songWindowData.total === 0
                  ? 'No tracks in window'
                  : songTimeRange === 'long_term'
                    ? `${Math.round((songWindowData.stillInRotationCount / songWindowData.total) * 100)}% also in 6m or 4w · ${songWindowData.evergreenCount} in all 3`
                    : songTimeRange === 'medium_term'
                      ? `${Math.round((songWindowData.holdingInto4wCount / songWindowData.total) * 100)}% still in 4w · ${songWindowData.fromAllTimeCount} from All-Time`
                      : `${Math.round((songWindowData.freshArrivalsCount / songWindowData.total) * 100)}% new vs 6m & All-Time`}
              </div>
            </div>

            <div className="kpiCard">
              <div
                className="kpiValue kpiValueText"
                title={songWindowData.topArtistName || undefined}
              >
                {songWindowData.topArtistName || '—'}
              </div>
              <div className="kpiLabel">
                Top Artist ({activeSongWindowMeta.shortLabel})
              </div>
              <div className="kpiSub">
                {songWindowData.total > 0
                  ? `${songWindowData.topArtistCount} ${songWindowData.topArtistCount === 1 ? 'track' : 'tracks'} · ${songWindowData.uniqueArtistCount} unique ${songWindowData.uniqueArtistCount === 1 ? 'artist' : 'artists'}`
                  : 'No tracks in window'}
              </div>
            </div>

            <div className="kpiCard">
              <div className="kpiValue accentPurple">
                {songWindowData.medianYear ?? '—'}
              </div>
              <div className="kpiLabel">
                Median Release Year
                <InfoTooltip
                  title="Listening Era"
                  body={`Median album release year across your ${activeSongWindowMeta.label} Top ${songWindowData.total || 50} tracks.`}
                />
              </div>
              <div className="kpiSub">
                {songWindowData.minYear && songWindowData.maxYear
                  ? songWindowData.minYear === songWindowData.maxYear
                    ? `All released in ${songWindowData.minYear}`
                    : `Spans ${songWindowData.minYear}–${songWindowData.maxYear}`
                  : 'Release dates unavailable'}
              </div>
            </div>

            <button
              type="button"
              className={`kpiCard kpiCardInteractive ${songFilterChip === 'unliked' ? 'activeFilter' : ''}`}
              disabled={
                songWindowData.unlikedCount === 0 &&
                songFilterChip !== 'unliked'
              }
              onClick={() =>
                setSongFilterChip((prev) =>
                  prev === 'unliked' ? 'all' : 'unliked',
                )
              }
              title={
                songWindowData.unlikedCount > 0
                  ? 'Click to filter to tracks not yet in your Liked Songs'
                  : 'All tracks in this window are saved in your Liked Songs'
              }
            >
              <div className="kpiValue accentAmber">
                {songWindowData.total === 0
                  ? '0'
                  : `${songWindowData.likedCount} / ${songWindowData.total}`}
              </div>
              <div className="kpiLabel">Saved to Liked Songs</div>
              <div className="kpiSub">
                {songWindowData.total === 0
                  ? 'No tracks in window'
                  : songWindowData.unlikedCount > 0
                    ? `${songWindowData.unlikedCount} unliked · ${songFilterChip === 'unliked' ? 'showing unliked' : 'click to filter'}`
                    : '100% saved in your library'}
              </div>
            </button>
          </div>
        ) : topSection === 'artists' ? (
          <div className="kpiGrid">
            <div className="kpiCard">
              <div className="kpiValue">
                {dataset.savedTracks.length.toLocaleString()}
              </div>
              <div className="kpiLabel">Liked Songs Indexed</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {rankedArtists.length.toLocaleString()}
              </div>
              <div className="kpiLabel">
                Artists in Library
                <InfoTooltip
                  title="Artists in Library"
                  body="Distinct artists credited across all of your Spotify Liked Songs."
                />
              </div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue accentGreen">
                {rankedArtists[0]?.likedSongsCount ?? 0}
              </div>
              <div className="kpiLabel">
                {rankedArtists[0]
                  ? `${rankedArtists[0].artistName} (Liked Songs)`
                  : 'Top Artist Liked Songs'}
              </div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue accentPurple">
                {artistsWithTopTracksCount}
              </div>
              <div className="kpiLabel">
                Artists in Your Top 50
                <InfoTooltip
                  title="Artists in Your Top 50"
                  body="Artists from your library who appear in your Spotify Top 50 most-played tracks (Last 4 Weeks, Last 6 Months, or All-Time)."
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="kpiGrid">
            <div className="kpiCard">
              <div className="kpiValue">
                {dataset.savedTracks.length.toLocaleString()}
              </div>
              <div className="kpiLabel">Liked Songs Indexed</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">{scoredAlbums.length}</div>
              <div className="kpiLabel">
                Qualifying Albums
                <InfoTooltip
                  title="Qualifying Albums"
                  body="Distinct albums in your Liked Songs that meet your current Minimum Album Length, Minimum Liked Songs, and Full Albums Only filters."
                />
              </div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue accentGreen">{noSkipCount}</div>
              <div className="kpiLabel">
                “No-Skip” Albums (100% Liked)
                <InfoTooltip
                  title="No-Skip Albums (S Tier)"
                  body="Albums where you have liked 100% of the entire tracklist—earning the ★ No-Skip badge and an automatic spot in S Tier."
                />
              </div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue accentPurple">{topBoostedCount}</div>
              <div className="kpiLabel">
                Albums w/ Your Top 50 Tracks
                <InfoTooltip
                  title="Spotify Top 50 Tracks Boost"
                  body="We pull your Top 50 most-streamed songs from Spotify across 3 windows: Last 4 Weeks, Last 6 Months, and All-Time. Albums containing these heavy-rotation tracks receive a ranking boost based on the song's rank (#1–#50) and how many time ranges it appears in."
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Controls & Filter Bar */}
      {topSection === 'artists' && !selectedArtist && (
        <div className="card controlsCard">
          <div className="controlsTopRow">
            <div className="controlGroup">
              <span className="controlHeading">Sort Artists By</span>
              <div className="segmented">
                <button
                  type="button"
                  className={`segBtn ${artistSortMode === 'liked_songs' ? 'active' : ''}`}
                  onClick={() => setArtistSortMode('liked_songs')}
                >
                  💚 # of Liked Songs
                </button>
                <button
                  type="button"
                  className={`segBtn ${artistSortMode === 'top_tracks' ? 'active' : ''}`}
                  onClick={() => setArtistSortMode('top_tracks')}
                >
                  🔥 Top 50 Hits
                </button>
                <button
                  type="button"
                  className={`segBtn ${artistSortMode === 'catalog_pct' ? 'active' : ''}`}
                  onClick={() => setArtistSortMode('catalog_pct')}
                >
                  📊 Catalog % Liked
                </button>
                <button
                  type="button"
                  className={`segBtn ${artistSortMode === 'name' ? 'active' : ''}`}
                  onClick={() => setArtistSortMode('name')}
                >
                  A–Z
                </button>
              </div>
            </div>
          </div>

          <div className="filtersRow">
            <label className="sliderFilter">
              <span>
                Card Size: <strong>{gridColumns} per row</strong>
              </span>
              <input
                type="range"
                min={MIN_GRID_COLUMNS}
                max={MAX_GRID_COLUMNS}
                step={1}
                value={gridColumns}
                onChange={(e) => setGridColumns(Number(e.target.value))}
              />
            </label>

            <input
              type="search"
              className="input searchBox"
              placeholder="Filter artists…"
              value={artistFilterQuery}
              onChange={(e) => setArtistFilterQuery(e.target.value)}
            />
          </div>
        </div>
      )}

      {topSection === 'albums' && (
      <div className="card controlsCard">
        <div className="controlsTopRow">
          <div className="controlGroup">
            <span className="controlHeading">
              Ranking Formula
              <InfoTooltip
                title="How Ranking Works"
                body="Weighted Score combines Bayesian-smoothed % Liked (55%), Liked Song Volume (25%), Top 50 Tracks Boost (15%), and Recency of Likes (5%) so 1-track singles don't beat full albums."
              />
            </span>
            <div className="segmented">
              <button
                type="button"
                className={`segBtn ${rankingMode === 'weighted' ? 'active' : ''}`}
                onClick={() => setRankingMode('weighted')}
              >
                Weighted Score
              </button>
              <button
                type="button"
                className={`segBtn ${rankingMode === 'proportion' ? 'active' : ''}`}
                onClick={() => setRankingMode('proportion')}
              >
                Pure % Liked
              </button>
              <button
                type="button"
                className={`segBtn ${rankingMode === 'count' ? 'active' : ''}`}
                onClick={() => setRankingMode('count')}
              >
                # of Liked Songs
              </button>
              <button
                type="button"
                className={`segBtn ${rankingMode === 'custom' ? 'active' : ''}`}
                onClick={() => setRankingMode('custom')}
              >
                Custom Formula ⚙
              </button>
            </div>
          </div>

          <div className="controlGroup">
            <span className="controlHeading">
              View Layout
              <InfoTooltip
                title="View Layouts"
                body="Switch between Grid Cards, a sortable Ranking Table, or Fibonacci Tiering (S = 1+2, A = 3+5, B = 8+13, etc.). Use the Artists tab at the top to inspect an artist's full catalog & build custom shareable artist tier lists."
              />
            </span>
            <div className="viewLayoutActionRow">
              <div className="segmented">
                  <button
                    type="button"
                    className={`segBtn ${albumViewLayout === 'grid' ? 'active' : ''}`}
                    onClick={() => setAlbumViewLayout('grid')}
                  >
                    ⊞ Grid Cards
                  </button>
                  <button
                    type="button"
                    className={`segBtn ${albumViewLayout === 'list' ? 'active' : ''}`}
                    onClick={() => setAlbumViewLayout('list')}
                  >
                    ☰ Ranking Table
                  </button>
                  <button
                    type="button"
                    className={`segBtn ${albumViewLayout === 'tier' ? 'active' : ''}`}
                    onClick={() => setAlbumViewLayout('tier')}
                  >
                    🏆 Tiering
                  </button>
                </div>
              <button
                type="button"
                className="button shareDownloadBtn"
                onClick={handleDownloadShareImage}
                disabled={scoredAlbums.length === 0 || isExportingImage}
                title={
                  viewLayout === 'artist'
                    ? 'Choose Standard Artist Card Layout or Custom Artist Tier Ranking (2880×2880 1:1 PNG)'
                    : `Download a 1:1 shareable ${
                        viewLayout === 'grid'
                          ? 'Grid Cards'
                          : viewLayout === 'list'
                            ? 'Ranking Table'
                            : gradeBasedTiering
                              ? 'Grade Tier Board'
                              : 'Fibonacci Tier Board'
                      } image with joint logo signature`
                }
              >
                <span className="shareDownloadIcon" aria-hidden="true">
                  {isExportingImage ? '⏳' : isMobileDevice ? '⬆' : '⬇'}
                </span>
                <span>
                  {isExportingImage
                    ? 'Rendering 1:1 PNG…'
                    : isMobileDevice
                      ? 'Save 1:1 Image'
                      : 'Download 1:1 Image'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {rankingMode === 'custom' && (
          <div className="customWeightsDrawer">
            <div className="weightsHeader">
              <strong>Custom Scoring Formula Weights</strong>
              <button
                type="button"
                className="textLinkBtn"
                onClick={() => setCustomWeights(DEFAULT_WEIGHTS)}
              >
                Reset to Recommended Defaults
              </button>
            </div>
            <div className="slidersGrid">
              <label className="sliderLabel">
                <span>
                  Bayesian % Liked
                  <InfoTooltip
                    title="Bayesian-Smoothed % Liked"
                    body="Confidence-adjusted % Liked: (liked + 3.2 × 0.28) ÷ (total + 3.2). Pulls tiny 1–2 track singles toward a 28% baseline so a 1/1 single doesn't automatically outrank a 14/15 full album."
                  />
                  : <strong>{customWeights.proportionWeight}</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={customWeights.proportionWeight}
                  onChange={(e) =>
                    handleWeightChange(
                      'proportionWeight',
                      Number(e.target.value),
                    )
                  }
                />
              </label>
              <label className="sliderLabel">
                <span>
                  Liked Song Volume:{' '}
                  <strong>{customWeights.volumeWeight}</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={customWeights.volumeWeight}
                  onChange={(e) =>
                    handleWeightChange('volumeWeight', Number(e.target.value))
                  }
                />
              </label>
              <label className="sliderLabel">
                <span>
                  Top 50 Tracks Boost:{' '}
                  <strong>{customWeights.topTracksWeight}</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={customWeights.topTracksWeight}
                  onChange={(e) =>
                    handleWeightChange(
                      'topTracksWeight',
                      Number(e.target.value),
                    )
                  }
                />
              </label>
              <label className="sliderLabel">
                <span>
                  Recency of Likes:{' '}
                  <strong>{customWeights.recencyWeight}</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={customWeights.recencyWeight}
                  onChange={(e) =>
                    handleWeightChange('recencyWeight', Number(e.target.value))
                  }
                />
              </label>
            </div>
          </div>
        )}

        <div className="filtersRow">
          {(viewLayout === 'grid' || viewLayout === 'artist') && (
            <label className="sliderFilter">
              <span>
                Card Size: <strong>{gridColumns} per row</strong>
              </span>
              <input
                type="range"
                min={MIN_GRID_COLUMNS}
                max={MAX_GRID_COLUMNS}
                step={1}
                value={gridColumns}
                onChange={(e) => setGridColumns(Number(e.target.value))}
              />
            </label>
          )}

          {viewLayout === 'tier' && (
            <label className="toggle">
              <input
                type="checkbox"
                checked={gradeBasedTiering}
                onChange={(e) => setGradeBasedTiering(e.target.checked)}
              />
              <span>
                Grade-based Tiering
                <InfoTooltip
                  title="Grade-based Tiering"
                  body="Assigns albums to tiers by score thresholds instead of Fibonacci bucket counts: S (100% / No-Skip), A (≥90%), B (≥80%), C (≥70%), D (≥60%), and F (<60%)."
                />
              </span>
            </label>
          )}

          <input
            type="search"
            className="input searchBox"
            placeholder="Filter by album or artist…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>
      )}

      {/* Results Area */}
      {topSection === 'songs' ? (
        <TopSongsView
          timeRange={songTimeRange}
          filterChip={songFilterChip}
          onChangeFilterChip={setSongFilterChip}
          windowData={songWindowData}
          onRefreshLibrary={onRefreshLibrary}
        />
      ) : topSection === 'artists' ? (
        selectedArtist ? (
          <ArtistDetailView
            artist={selectedArtist}
            artistRank={
              rankedArtists.findIndex(
                (a) => a.artistKey === selectedArtist.artistKey,
              ) + 1
            }
            artistGroup={selectedArtistGroup}
            detailTab={artistDetailTab}
            onChangeDetailTab={setArtistDetailTab}
            onBack={() => {
              setSelectedArtistKey(null)
              setExpandedAlbumKey(null)
            }}
            gridColumns={gridColumns}
            expandedAlbumKey={expandedAlbumKey}
            onToggleExpand={toggleExpandAlbum}
            trackFilter={trackFilter}
            onChangeTrackFilter={setTrackFilter}
            hydratingAlbumId={hydratingAlbumId}
            onHydrateAlbum={onHydrateAlbum}
            onHydrateArtistImages={onHydrateArtistImages}
            onOpenDownloadModal={openArtistDownloadModal}
          />
        ) : (
          <ArtistsGridView
            artists={filteredRankedArtists}
            maxLikedSongsCount={rankedArtists[0]?.likedSongsCount ?? 1}
            visibleCount={visibleArtistCount}
            onShowMore={() => setVisibleArtistCount((c) => c + 60)}
            gridColumns={gridColumns}
            searchQuery={artistFilterQuery}
            onSelectArtist={(key) => {
              setSelectedArtistKey(key)
              setExpandedAlbumKey(null)
            }}
            onHydrateArtistImages={onHydrateArtistImages}
          />
        )
      ) : scoredAlbums.length === 0 ? (
        <div className="card emptyState">
          <h3>No albums match your current filters</h3>
          <p className="muted">
            Try lowering the minimum track threshold or clearing your search
            query.
          </p>
        </div>
      ) : viewLayout === 'grid' ? (
        <div
          className={`albumsGridCards cols-${gridColumns}`}
          style={
            {
              '--grid-cols': gridColumns,
            } as CSSProperties
          }
        >
          {scoredAlbums.map((album, idx) => {
            const rank = idx + 1
            const gridInterval = gridColumns * 2
            const showBrandBreak =
              rank % gridInterval === 0 ||
              (rank === scoredAlbums.length && scoredAlbums.length < gridInterval)
            return (
              <Fragment key={album.key}>
                <AlbumGridCard
                  album={album}
                  rank={rank}
                  isExpanded={expandedAlbumKey === album.key}
                  onToggleExpand={() => toggleExpandAlbum(album)}
                  trackFilter={trackFilter}
                  onChangeTrackFilter={setTrackFilter}
                  isHydrating={hydratingAlbumId === album.albumId}
                  onHydrateAlbum={
                    onHydrateAlbum
                      ? () => onHydrateAlbum(album.albumId)
                      : undefined
                  }
                />
                {showBrandBreak && (
                  <BrandSignatureRow variant="grid" index={Math.floor(rank / gridInterval)} />
                )}
              </Fragment>
            )
          })}
        </div>
      ) : viewLayout === 'tier' ? (
        <FibonacciTierView
          albums={scoredAlbums}
          gradeBased={gradeBasedTiering}
          expandedAlbumKey={expandedAlbumKey}
          onToggleExpand={toggleExpandAlbum}
          trackFilter={trackFilter}
          onChangeTrackFilter={setTrackFilter}
          hydratingAlbumId={hydratingAlbumId}
          onHydrateAlbum={onHydrateAlbum}
        />
      ) : (
        <div className="card tableCard">
          <div className="tableWrap">
            <table className="rankingTable">
              <thead>
                <tr>
                  <th className="colRank">Rank</th>
                  <th className="colAlbum">Album</th>
                  <th className="colArtist">Artist</th>
                  <th className="colYear">Year</th>
                  <th className="colLiked">Liked / Total</th>
                  <th className="colPct">% Liked</th>
                  <th className="colTopHits">
                    Top 50 Hits
                    <InfoTooltip
                      title="Top 50 Hits on Album"
                      body="Number of songs on this album that appear in your Spotify Top 50 most-played tracks (4-week, 6-month, or all-time)."
                    />
                  </th>
                  <th className="colScore">Score</th>
                  <th className="colTracklist" style={{ textAlign: 'right' }}>
                    Tracklist
                  </th>
                </tr>
              </thead>
              <tbody>
                {scoredAlbums.map((album, idx) => {
                  const isExpanded = expandedAlbumKey === album.key
                  const pct = Math.round(album.proportionLiked * 100)
                  const unlikedCount = Math.max(
                    0,
                    album.totalTracks - album.likedCount,
                  )
                  const rank = idx + 1
                  const tableInterval = 5
                  const showTableBrandBreak =
                    rank % tableInterval === 0 ||
                    (rank === scoredAlbums.length &&
                      scoredAlbums.length < tableInterval)
                  return (
                    <Fragment key={album.key}>
                      <tr
                        className={`rankingRow ${isExpanded ? 'expandedRow' : ''}`}
                        onClick={() => toggleExpandAlbum(album)}
                      >
                        <td className="tdRank">
                          <span
                            className={`tableRankBadge ${rank <= 3 ? `top${rank}` : ''}`}
                          >
                            #{rank}
                          </span>
                        </td>
                        <td className="tdAlbum">
                          <div className="tableAlbumCell">
                            {album.coverUrl ? (
                              <img
                                src={album.coverUrl}
                                alt={album.name}
                                className="tableThumb"
                                loading="lazy"
                                onError={(e) =>
                                  handleAlbumCoverError(
                                    e,
                                    album.fallbackCoverUrl,
                                  )
                                }
                              />
                            ) : (
                              <div className="tableThumbFallback">💿</div>
                            )}
                            <div className="tableAlbumInfo">
                              <div className="tableAlbumTitle">{album.name}</div>
                              <div className="tableAlbumMobileMeta">
                                <span className="tableAlbumMobileArtist">
                                  {album.artists.map((a) => a.name).join(', ')}
                                </span>
                                {album.releaseYear && (
                                  <>
                                    <span className="dot">•</span>
                                    <span className="tableAlbumMobileYear">
                                      {album.releaseYear}
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="tableInlineBadges">
                                {unlikedCount === 0 && (
                                  <span className="metaBadge noSkip">
                                    ★ No-Skip
                                  </span>
                                )}
                                {album.mergedEditionNames.length > 1 && (
                                  <span
                                    className="metaBadge merged"
                                    title={`Merged editions: ${album.mergedEditionNames.join(' + ')}`}
                                  >
                                    ✨ {album.mergedEditionNames.length}{' '}
                                    editions merged
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="tdArtist tableArtistCell">
                          {album.artists.map((a) => a.name).join(', ')}
                        </td>
                        <td className="tdYear monoCell">{album.releaseYear}</td>
                        <td className="tdLiked monoCell">
                          <strong>{album.likedCount}</strong> /{' '}
                          {album.totalTracks}
                        </td>
                        <td className="tdPct">
                          <div className="tablePctCell">
                            <span className="tablePctVal">{pct}%</span>
                            <div className="progressBar tableMiniBar">
                              <div
                                className="progressFill"
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td
                          className={`tdTopHits ${album.topTracksCount === 0 ? 'isEmpty' : ''}`}
                        >
                          {album.topTracksCount > 0 ? (
                            <span className="metaBadge flame">
                              🔥 {album.topTracksCount} Top{' '}
                              {album.topTracksCount === 1 ? 'Track' : 'Tracks'}
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td className="tdScore">
                          <span className="scorePill">
                            {album.finalScore.toFixed(1)}
                          </span>
                        </td>
                        <td
                          className="tdTracklist"
                          style={{ textAlign: 'right' }}
                        >
                          <button
                            type="button"
                            className="tableExpandBtn"
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleExpandAlbum(album)
                            }}
                          >
                            {isExpanded ? '▴ Hide' : '▾ Tracks'}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="tableDrawerRow">
                          <td colSpan={9} style={{ padding: 0 }}>
                            <TracklistDrawerContent
                              album={album}
                              trackFilter={trackFilter}
                              onChangeTrackFilter={setTrackFilter}
                              isHydrating={hydratingAlbumId === album.albumId}
                              onHydrateAlbum={
                                onHydrateAlbum
                                  ? () => {
                                      setHydratingAlbumId(album.albumId)
                                      onHydrateAlbum(album.albumId)
                                        .catch(() => {})
                                        .finally(() =>
                                          setHydratingAlbumId((prev) =>
                                            prev === album.albumId
                                              ? null
                                              : prev,
                                          ),
                                        )
                                    }
                                  : undefined
                              }
                            />
                          </td>
                        </tr>
                      )}
                      {showTableBrandBreak && (
                        <tr className="tableBrandDividerRow" aria-hidden="true">
                          <td colSpan={9}>
                            <BrandSignatureRow
                              variant="table"
                              index={Math.floor(rank / tableInterval)}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isArtistDownloadModalOpen && selectedArtistGroup && customArtistTiers && (
        <ArtistDownloadModal
          artistSummary={selectedArtistGroup}
          mode={artistDownloadModalMode}
          onChangeMode={setArtistDownloadModalMode}
          tiers={customArtistTiers}
          onChangeTiers={setCustomArtistTiers}
          isExporting={isExportingImage}
          isMobileDevice={isMobileDevice}
          onClose={() => setIsArtistDownloadModalOpen(false)}
          onExport={(mode, tiersToUse) => {
            void handleExportArtistImage(mode, tiersToUse)
          }}
        />
      )}

      {mobileSavePreview && (
        <MobileSaveImageModal
          preview={mobileSavePreview}
          onClose={() => setMobileSavePreview(null)}
        />
      )}
    </div>
  )
}

interface BrandSignatureRowProps {
  variant: 'grid' | 'table'
  index: number
}

function BrandSignatureRow({ variant, index }: BrandSignatureRowProps) {
  const reverseOrder = index % 2 === 0
  return (
    <div
      className={`brandSignatureBreak ${variant === 'grid' ? 'gridBreak' : 'tableBreak'}`}
      aria-hidden="true"
    >
      <span className="brandBreakLine" />
      <div className={`brandBreakLogos ${reverseOrder ? 'reversed' : ''}`}>
        <img
          src={brandLogoUrl}
          alt="RovA Logo"
          className="brandLogoImg"
          loading="lazy"
        />
        <span className="brandBreakDot">•</span>
        <img
          src={freehandSignatureUrl}
          alt="RovA Hand Signature"
          className="brandSignatureImg"
          loading="lazy"
        />
      </div>
      <span className="brandBreakLine" />
    </div>
  )
}

interface AlbumArtistCardContext {
  artistRank: number
  globalRank: number
  sharePct: number
  scoreDelta: number
}

interface AlbumGridCardProps {
  album: ScoredAlbum
  rank: number
  isExpanded: boolean
  onToggleExpand: () => void
  trackFilter: 'all' | 'liked' | 'missing'
  onChangeTrackFilter: (f: 'all' | 'liked' | 'missing') => void
  isHydrating?: boolean
  onHydrateAlbum?: () => void
  artistContext?: AlbumArtistCardContext
}

function AlbumGridCard({
  album,
  rank,
  isExpanded,
  onToggleExpand,
  trackFilter,
  onChangeTrackFilter,
  isHydrating,
  onHydrateAlbum,
  artistContext,
}: AlbumGridCardProps) {
  const pct = Math.round(album.proportionLiked * 100)
  const unlikedCount = Math.max(0, album.totalTracks - album.likedCount)

  return (
    <div className={`gridAlbumCard ${isExpanded ? 'expanded' : ''}`}>
      <div
        className="gridCardClickArea"
        onClick={onToggleExpand}
        title={`${album.name} — ${album.primaryArtist} (${pct}% liked)`}
      >
        <div className="gridCoverContainer">
          {album.coverUrl ? (
            <img
              src={album.coverUrl}
              alt={album.name}
              className="gridAlbumCover"
              loading="lazy"
              onError={(e) =>
                handleAlbumCoverError(e, album.fallbackCoverUrl)
              }
            />
          ) : (
            <div className="gridAlbumFallback">💿</div>
          )}
          <span className={`gridRankBadge ${rank <= 3 ? `top${rank}` : ''}`}>
            {artistContext ? (
              <>
                <span className="rankPrefix">Artist </span>#{artistContext.artistRank}
              </>
            ) : (
              `#${rank}`
            )}
          </span>
          <span
            className="gridScoreOverlay"
            title="Composite Album Ranking Score"
          >
            {album.finalScore.toFixed(1)} pts
          </span>
        </div>

        <div className="gridCardBody">
          <h3 className="gridAlbumTitle" title={album.name}>
            {album.name}
          </h3>
          <div className="gridAlbumSub">
            <span>{album.artists.map((a) => a.name).join(', ')}</span>
            <span className="dot">•</span>
            <span>{album.releaseYear}</span>
          </div>

          {artistContext && (
            <div className="artistExtraMetaRow">
              <span className="artistMetaChip global">
                Global #{artistContext.globalRank}
              </span>
              <span className="artistMetaChip share">
                {artistContext.sharePct}% of artist likes
              </span>
              <span
                className={`artistMetaChip delta ${artistContext.scoreDelta >= 0 ? 'pos' : 'neg'}`}
              >
                {artistContext.scoreDelta >= 0 ? '+' : ''}
                {artistContext.scoreDelta.toFixed(1)} vs avg
              </span>
            </div>
          )}

          <div className="completionBlock">
            <div className="completionLabels">
              <span className="completionPrimary">
                <strong>{pct}%</strong>
                <span className="completionCount">
                  {' '}({album.likedCount}/{album.totalTracks} liked)
                </span>
              </span>
              {unlikedCount === 0 ? (
                <span className="perfectBadge">★ No-Skip</span>
              ) : (
                <span className="missingHint">{unlikedCount} left</span>
              )}
            </div>
            <div className="progressBar">
              <div
                className="progressFill"
                style={{ width: `${Math.min(100, pct)}%` }}
              />
            </div>
          </div>

          <div className="metaBadges">
            {album.topTracksCount > 0 && (
              <span className="metaBadge flame">
                🔥 {album.topTracksCount} Top{' '}
                {album.topTracksCount === 1 ? 'Track' : 'Tracks'}
              </span>
            )}
            {album.mergedEditionNames.length > 1 && (
              <span
                className="metaBadge merged"
                title={`Merged editions: ${album.mergedEditionNames.join(' + ')}`}
              >
                ✨ Deluxe Merged
              </span>
            )}
            <span className="expandToggleLabel">
              {isExpanded ? '▴ Hide' : '▾ Tracklist'}
            </span>
          </div>
        </div>
      </div>

      {isExpanded && (
        <TracklistDrawerContent
          album={album}
          trackFilter={trackFilter}
          onChangeTrackFilter={onChangeTrackFilter}
          isHydrating={isHydrating}
          onHydrateAlbum={onHydrateAlbum}
        />
      )}
    </div>
  )
}

const TIER_LETTERS = ['S', 'A', 'B', 'C', 'D', 'F'] as const
const NON_S_TIER_LETTERS = ['A', 'B', 'C', 'D', 'F'] as const
// 10 Fibonacci levels across A, B, C, D, F (2 per tier; S tier is reserved exclusively for 100% / No-Skip albums)
const NON_S_FIBONACCI_LEVELS = [
  3, 5, 8, 13, 21, 34, 55, 89, 144, 233,
] as const

export function isNoSkipAlbum(album: ScoredAlbum): boolean {
  const unlikedCount = Math.max(0, album.totalTracks - album.likedCount)
  const pct = Math.round(album.proportionLiked * 100)
  return (
    (album.totalTracks > 0 && unlikedCount === 0) ||
    pct >= 100 ||
    Math.round(album.finalScore) >= 100
  )
}

export interface FibonacciLevel {
  levelIndex: number
  baseFibonacci: number
  capacity: number
  items: { album: ScoredAlbum; rank: number }[]
}

export interface FibonacciTierGroup {
  tierLetter: (typeof TIER_LETTERS)[number]
  tierIndex: number
  levels: FibonacciLevel[]
  totalCapacity: number
  totalItems: number
}

/**
 * Distributes `albums` across S, A, B, C, D, and F tiers (always ending at F tier):
 * - S tier ALWAYS contains all (and only) "No-Skip" / 100% albums (`isNoSkipAlbum`),
 *   regardless of which Ranking Formula or filter setting is active.
 * - Remaining (<100%) albums are distributed across A, B, C, D, and F tiers using
 *   2 Fibonacci levels per tier (A: 3+5, B: 8+13, C: 21+34, D: 55+89, F: 144+rest),
 *   scaling proportionally for smaller libraries and always ending at F tier.
 */
export function buildFibonacciTierGroups(
  albums: ScoredAlbum[],
): FibonacciTierGroup[] {
  if (albums.length === 0) return []

  const noSkipAlbums = albums.filter((a) => isNoSkipAlbum(a))
  const remainingAlbums = albums.filter((a) => !isNoSkipAlbum(a))

  const groups: FibonacciTierGroup[] = []
  let rankCursor = 1

  // Build S Tier from all No-Skip / 100% albums
  if (noSkipAlbums.length > 0) {
    const sCount = noSkipAlbums.length
    const sLevels: FibonacciLevel[] = []
    if (sCount === 1) {
      sLevels.push({
        levelIndex: 0,
        baseFibonacci: 1,
        capacity: 1,
        items: [{ album: noSkipAlbums[0], rank: rankCursor++ }],
      })
    } else {
      // Split across S tier's 2 sub-levels in a ~1:2 Fibonacci pyramid ratio
      const firstRowCount = Math.max(1, Math.floor(sCount / 3))
      const firstSlice = noSkipAlbums
        .slice(0, firstRowCount)
        .map((album) => ({ album, rank: rankCursor++ }))
      const secondSlice = noSkipAlbums
        .slice(firstRowCount)
        .map((album) => ({ album, rank: rankCursor++ }))
      sLevels.push(
        {
          levelIndex: 0,
          baseFibonacci: 1,
          capacity: firstSlice.length,
          items: firstSlice,
        },
        {
          levelIndex: 1,
          baseFibonacci: 2,
          capacity: secondSlice.length,
          items: secondSlice,
        },
      )
    }
    groups.push({
      tierLetter: 'S',
      tierIndex: 0,
      levels: sLevels,
      totalCapacity: sCount,
      totalItems: sCount,
    })
  } else {
    groups.push({
      tierLetter: 'S',
      tierIndex: 0,
      levels: [],
      totalCapacity: 0,
      totalItems: 0,
    })
  }

  // Distribute remaining (<100%) albums across A, B, C, D, F (10 Fibonacci levels)
  const m = remainingAlbums.length
  if (m === 0) {
    return groups
  }

  const totalNonSLevels = NON_S_FIBONACCI_LEVELS.length // 10 (2 per tier across A, B, C, D, F)
  const fullNonSFibSum = NON_S_FIBONACCI_LEVELS.reduce((s, v) => s + v, 0) // 605

  let capacities: number[]

  if (m >= fullNonSFibSum) {
    capacities = [...NON_S_FIBONACCI_LEVELS]
    const first9Sum = capacities.slice(0, 9).reduce((s, v) => s + v, 0)
    capacities[9] = m - first9Sum
  } else if (m < NON_S_TIER_LETTERS.length) {
    // Fewer than 5 remaining albums: 1 per active tier, always ending at F tier
    capacities = new Array(totalNonSLevels).fill(0)
    for (let i = 0; i < m; i += 1) {
      const tierIdx =
        i === m - 1 ? NON_S_TIER_LETTERS.length - 1 : i
      capacities[tierIdx * 2] += 1
    }
  } else {
    capacities = new Array(totalNonSLevels).fill(0)
    if (m >= totalNonSLevels) {
      for (let i = 0; i < totalNonSLevels; i += 1) {
        capacities[i] = 1
      }
      const extra = m - totalNonSLevels
      if (extra > 0) {
        const rawWeights = NON_S_FIBONACCI_LEVELS.map((fib) =>
          Math.max(0, Math.pow(fib, 0.65) - 0.85),
        )
        const weightSum = rawWeights.reduce((s, w) => s + w, 0)
        const exactExtras = rawWeights.map((w) => (w / weightSum) * extra)
        const floored = exactExtras.map((v) => Math.floor(v))
        const leftover = extra - floored.reduce((s, v) => s + v, 0)

        const remainders = exactExtras
          .map((v, idx) => ({ idx, rem: v - floored[idx] }))
          .sort((a, b) => b.rem - a.rem || b.idx - a.idx)

        for (let k = 0; k < leftover; k += 1) {
          floored[remainders[k].idx] += 1
        }
        for (let i = 0; i < totalNonSLevels; i += 1) {
          capacities[i] += floored[i]
        }
      }
    } else {
      // 5 <= m < 10: 1 album in each of A, B, C, D, F, then fill second sub-levels from F upward
      for (let t = 0; t < NON_S_TIER_LETTERS.length; t += 1) {
        capacities[t * 2] = 1
      }
      let extra = m - NON_S_TIER_LETTERS.length
      for (
        let t = NON_S_TIER_LETTERS.length - 1;
        t >= 0 && extra > 0;
        t -= 1
      ) {
        capacities[t * 2 + 1] = 1
        extra -= 1
      }
    }
  }

  const nonSLevels: FibonacciLevel[] = []
  let remCursor = 0
  for (let i = 0; i < totalNonSLevels; i += 1) {
    const cap = capacities[i]
    const slice = remainingAlbums
      .slice(remCursor, remCursor + cap)
      .map((album) => ({
        album,
        rank: rankCursor++,
      }))
    nonSLevels.push({
      levelIndex: i + 2,
      baseFibonacci: NON_S_FIBONACCI_LEVELS[i],
      capacity: cap,
      items: slice,
    })
    remCursor += cap
  }

  for (let t = 0; t < NON_S_TIER_LETTERS.length; t += 1) {
    const pair = nonSLevels
      .slice(t * 2, t * 2 + 2)
      .filter((l) => l.items.length > 0)
    if (pair.length === 0) continue
    const tierLetter = NON_S_TIER_LETTERS[t]
    groups.push({
      tierLetter,
      tierIndex: t + 1,
      levels: pair,
      totalCapacity: pair.reduce((sum, l) => sum + l.capacity, 0),
      totalItems: pair.reduce((sum, l) => sum + l.items.length, 0),
    })
  }

  return groups
}

const GRADE_THRESHOLDS: {
  tierLetter: (typeof TIER_LETTERS)[number]
  minScore: number
  label: string
}[] = [
  { tierLetter: 'S', minScore: 100, label: '100%' },
  { tierLetter: 'A', minScore: 90, label: '≥ 90%' },
  { tierLetter: 'B', minScore: 80, label: '≥ 80%' },
  { tierLetter: 'C', minScore: 70, label: '≥ 70%' },
  { tierLetter: 'D', minScore: 60, label: '≥ 60%' },
  { tierLetter: 'F', minScore: -Infinity, label: '< 60%' },
]

export function buildGradeTierGroups(
  albums: ScoredAlbum[],
): FibonacciTierGroup[] {
  const rawBuckets = new Map<
    (typeof TIER_LETTERS)[number],
    ScoredAlbum[]
  >()
  for (const t of TIER_LETTERS) {
    rawBuckets.set(t, [])
  }

  const nonSThresholds = GRADE_THRESHOLDS.slice(1)
  for (const album of albums) {
    if (isNoSkipAlbum(album)) {
      rawBuckets.get('S')?.push(album)
    } else {
      const score = album.finalScore
      const matched =
        nonSThresholds.find((g) => score >= g.minScore) ??
        nonSThresholds[nonSThresholds.length - 1]
      rawBuckets.get(matched.tierLetter)?.push(album)
    }
  }

  let rankCursor = 1
  return GRADE_THRESHOLDS.map((g, tierIndex) => {
    const bucketAlbums = rawBuckets.get(g.tierLetter) || []
    const items = bucketAlbums.map((album) => ({
      album,
      rank: rankCursor++,
    }))
    return {
      tierLetter: g.tierLetter,
      tierIndex,
      levels: [
        {
          levelIndex: tierIndex,
          baseFibonacci: items.length,
          capacity: items.length,
          items,
        },
      ],
      totalCapacity: items.length,
      totalItems: items.length,
    }
  })
}

interface FibonacciTierViewProps {
  albums: ScoredAlbum[]
  gradeBased: boolean
  expandedAlbumKey: string | null
  onToggleExpand: (album: ScoredAlbum) => void
  trackFilter: 'all' | 'liked' | 'missing'
  onChangeTrackFilter: (f: 'all' | 'liked' | 'missing') => void
  hydratingAlbumId: string | null
  onHydrateAlbum?: (albumId: string) => Promise<void>
}

function FibonacciTierView({
  albums,
  gradeBased,
  expandedAlbumKey,
  onToggleExpand,
  trackFilter,
  onChangeTrackFilter,
  hydratingAlbumId,
  onHydrateAlbum,
}: FibonacciTierViewProps) {
  const tierGroups = useMemo(
    () =>
      gradeBased
        ? buildGradeTierGroups(albums)
        : buildFibonacciTierGroups(albums),
    [albums, gradeBased],
  )

  return (
    <div className="tierBoard">
      {tierGroups.map((group, groupIdx) => {
        const showTierBrandBreak =
          (groupIdx + 1) % 2 === 0 || groupIdx === tierGroups.length - 1
        const gradeLabel =
          group.tierLetter === 'S'
            ? '100%'
            : gradeBased
              ? GRADE_THRESHOLDS[group.tierIndex]?.label
              : null
        return (
          <Fragment key={group.tierLetter}>
            <section
              className={`card tierRowCard tier-${group.tierLetter.toLowerCase()}`}
            >
              <div className="tierBadgeCol">
                <div className="tierLetterBadge">{group.tierLetter}</div>
                {gradeLabel && (
                  <div className="tierMetaLabel">{gradeLabel}</div>
                )}
                <div className="tierMetaSub">
                  {group.totalItems}{' '}
                  {group.totalItems === 1 ? 'album' : 'albums'}
                </div>
              </div>

              <div className="tierLevelsCol">
                {group.totalItems === 0 ? (
                  <div
                    className="tierFibonacciLevel muted"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      fontSize: 13,
                      minHeight: 84,
                    }}
                  >
                    No albums in this score range
                  </div>
                ) : (
                  group.levels.map((level) => (
                    <div
                      key={level.levelIndex}
                      className="tierFibonacciLevel"
                    >
                      <div className="tierTilesGrid">
                        {level.items.map(({ album, rank }) => {
                          const isExpanded = expandedAlbumKey === album.key
                          const pct = Math.round(album.proportionLiked * 100)
                          return (
                            <Fragment key={album.key}>
                              <button
                                type="button"
                                className={`tierAlbumTile ${isExpanded ? 'active' : ''}`}
                                onClick={() => onToggleExpand(album)}
                                title={`#${rank} ${album.name} — ${album.primaryArtist} (${pct}% liked, ${album.finalScore.toFixed(1)} pts)`}
                              >
                                <div className="tierTileCoverWrap">
                                  {album.coverUrl ? (
                                    <img
                                      src={album.coverUrl}
                                      alt={album.name}
                                      className="tierTileCover"
                                      loading="lazy"
                                      onError={(e) =>
                                        handleAlbumCoverError(
                                          e,
                                          album.fallbackCoverUrl,
                                        )
                                      }
                                    />
                                  ) : (
                                    <div className="tierTileFallback">💿</div>
                                  )}
                                  <span
                                    className={`tierTileRank ${rank <= 3 ? `top${rank}` : ''}`}
                                  >
                                    #{rank}
                                  </span>
                                  <span className="tierTilePct">
                                    {group.tierLetter === 'S'
                                      ? '100%'
                                      : gradeBased
                                        ? `${album.finalScore.toFixed(0)} pts`
                                        : `${pct}%`}
                                  </span>
                                </div>
                                <div className="tierTileTitle">
                                  {album.name}
                                </div>
                                <div className="tierTileArtist">
                                  {album.primaryArtist}
                                </div>
                              </button>

                              {isExpanded && (
                                <div className="tierExpandedDrawerWrap">
                                  <TracklistDrawerContent
                                    album={album}
                                    trackFilter={trackFilter}
                                    onChangeTrackFilter={onChangeTrackFilter}
                                    isHydrating={
                                      hydratingAlbumId === album.albumId
                                    }
                                    onHydrateAlbum={
                                      onHydrateAlbum
                                        ? () => onHydrateAlbum(album.albumId)
                                        : undefined
                                    }
                                  />
                                </div>
                              )}
                            </Fragment>
                          )
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
            {showTierBrandBreak && (
              <BrandSignatureRow
                variant="grid"
                index={Math.floor((groupIdx + 1) / 2)}
              />
            )}
          </Fragment>
        )
      })}
    </div>
  )
}

interface TracklistDrawerContentProps {
  album: ScoredAlbum
  trackFilter: 'all' | 'liked' | 'missing'
  onChangeTrackFilter: (f: 'all' | 'liked' | 'missing') => void
  isHydrating?: boolean
  onHydrateAlbum?: () => void
}

function TracklistDrawerContent({
  album,
  trackFilter,
  onChangeTrackFilter,
  isHydrating,
  onHydrateAlbum,
}: TracklistDrawerContentProps) {
  const unlikedCount = Math.max(0, album.totalTracks - album.likedCount)
  const filteredTracks = useMemo(() => {
    if (trackFilter === 'liked') return album.tracks.filter((t) => t.isLiked)
    if (trackFilter === 'missing') return album.tracks.filter((t) => !t.isLiked)
    return album.tracks
  }, [album.tracks, trackFilter])

  return (
    <div className="tracklistDrawer">
      <div className="breakdownStrip">
        <div className="breakdownItem">
          <span className="breakdownLabel">
            Bayesian %
            <InfoTooltip
              title="Bayesian-Smoothed % Liked"
              body="Confidence-adjusted % Liked: (liked + 3.2 × 0.28) ÷ (total + 3.2). Pulls tiny 1–2 track singles toward a 28% baseline while rewarding high completion on deep, full-length albums."
            />
          </span>
          <strong>
            {Math.round(album.scoreBreakdown.proportionComponent)}
          </strong>
        </div>
        <div className="breakdownItem">
          <span className="breakdownLabel">Volume</span>
          <strong>{Math.round(album.scoreBreakdown.volumeComponent)}</strong>
        </div>
        <div className="breakdownItem">
          <span className="breakdownLabel">Top 50 Boost</span>
          <strong>{Math.round(album.scoreBreakdown.topTracksComponent)}</strong>
        </div>
        <div className="breakdownItem">
          <span className="breakdownLabel">Recency</span>
          <strong>{Math.round(album.scoreBreakdown.recencyComponent)}</strong>
        </div>
        <a
          href={album.spotifyUrl}
          target="_blank"
          rel="noreferrer"
          className="spotifyExternalLink"
        >
          Open Album in Spotify ↗
        </a>
      </div>

      {album.mergedEditionNames.length > 1 && (
        <div className="mergedNotice">
          Merged editions: {album.mergedEditionNames.join(' • ')}
        </div>
      )}

      <div className="trackFilterBar">
        <div className="segmented small">
          <button
            type="button"
            className={`segBtn ${trackFilter === 'all' ? 'active' : ''}`}
            onClick={() => onChangeTrackFilter('all')}
          >
            All Tracks ({album.tracks.length})
          </button>
          <button
            type="button"
            className={`segBtn ${trackFilter === 'liked' ? 'active' : ''}`}
            onClick={() => onChangeTrackFilter('liked')}
          >
            💚 Liked ({album.likedCount})
          </button>
          <button
            type="button"
            className={`segBtn ${trackFilter === 'missing' ? 'active' : ''}`}
            onClick={() => onChangeTrackFilter('missing')}
          >
            ○ Not Liked Yet ({unlikedCount})
          </button>
        </div>
        {!album.isTracklistComplete && (
          <span className="muted" style={{ fontSize: 12 }}>
            {isHydrating ? (
              'Loading full album tracklist from Spotify…'
            ) : onHydrateAlbum ? (
              <button
                type="button"
                className="textLinkBtn"
                onClick={onHydrateAlbum}
              >
                Load unliked tracks from Spotify
              </button>
            ) : (
              'Showing liked tracks from library'
            )}
          </span>
        )}
      </div>

      {filteredTracks.length === 0 ? (
        <div
          className="muted"
          style={{ padding: '14px 10px', fontSize: 13 }}
        >
          {isHydrating
            ? 'Fetching remaining album tracks from Spotify…'
            : !album.isTracklistComplete && trackFilter === 'missing'
              ? 'Full album tracklist has not been loaded yet.'
              : 'No tracks in this view.'}
        </div>
      ) : (
        <ul className="trackList">
          {filteredTracks.map((t) => (
            <li
              key={`${t.id}-${t.trackNumber}`}
              className={`trackRow ${t.isLiked ? 'liked' : 'unliked'}`}
            >
              <span className="trackNum">{t.trackNumber}</span>
              <span
                className={`trackHeart ${t.isLiked ? 'isLiked' : ''}`}
                title={t.isLiked ? 'In your Liked Songs' : 'Not liked yet'}
              >
                {t.isLiked ? '♥' : '♡'}
              </span>
              <div className="trackMain">
                <span className="trackName">{t.name}</span>
                {t.topTrackInfo &&
                  t.topTrackInfo.ranges.map((r) => {
                    const rangeRank =
                      t.topTrackInfo?.rankByRange?.[r] ??
                      t.topTrackInfo?.bestRank
                    return (
                      <span key={r} className="topTrackPill">
                        🔥 #{rangeRank} Top Track ({RANGE_LABELS[r] || r})
                      </span>
                    )
                  })}
              </div>
              <span className="trackDate">
                {t.isLiked && t.addedAt
                  ? `Liked ${formatDateShort(t.addedAt)}`
                  : 'Not in Liked Songs'}
              </span>
              <span className="trackDuration">
                {formatDuration(t.durationMs)}
              </span>
              {t.spotifyUrl && (
                <a
                  href={t.spotifyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="trackPlayLink"
                  title="Listen on Spotify"
                >
                  Play ↗
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function getArtistInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function getArtistFallbackGradient(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0
  }
  const hueA = Math.abs(hash) % 360
  const hueB = (hueA + 48) % 360
  return `linear-gradient(145deg, hsl(${hueA} 42% 24%), hsl(${hueB} 46% 14%))`
}

interface ArtistGridCardProps {
  artist: RankedArtist
  rank: number
  maxLikedSongsCount: number
  onSelect: () => void
}

function ArtistGridCard({
  artist,
  rank,
  maxLikedSongsCount,
  onSelect,
}: ArtistGridCardProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const hasPhoto = Boolean(artist.artistImageUrl) && !imgFailed
  const barPct =
    maxLikedSongsCount > 0
      ? Math.max(
          4,
          Math.min(
            100,
            Math.round((artist.likedSongsCount / maxLikedSongsCount) * 100),
          ),
        )
      : 0

  return (
    <div className="gridAlbumCard artistGridCard">
      <div
        className="gridCardClickArea"
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onSelect()
          }
        }}
        title={`${artist.artistName} — ${artist.likedSongsCount} liked ${artist.likedSongsCount === 1 ? 'song' : 'songs'}`}
      >
        <div className="gridCoverContainer artistCoverContainer">
          {hasPhoto ? (
            <img
              src={artist.artistImageUrl}
              alt={artist.artistName}
              className="gridAlbumCover artistCardPhoto"
              loading="lazy"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <div
              className="gridAlbumFallback artistCardFallback"
              style={{ background: getArtistFallbackGradient(artist.artistName) }}
            >
              <span>{getArtistInitials(artist.artistName)}</span>
            </div>
          )}
          <span className={`gridRankBadge ${rank <= 3 ? `top${rank}` : ''}`}>
            #{rank}
          </span>
          <span
            className="gridScoreOverlay artistLikesOverlay"
            title="Liked Songs by this artist"
          >
            {artist.likedSongsCount}{' '}
            {artist.likedSongsCount === 1 ? 'song' : 'songs'}
          </span>
        </div>

        <div className="gridCardBody">
          <h3 className="gridAlbumTitle" title={artist.artistName}>
            {artist.artistName}
          </h3>

          <div className="completionBlock">
            <div className="completionLabels">
              <span className="completionPrimary">
                <strong>{artist.likedSongsCount}</strong>
                <span className="completionCount">
                  {' '}
                  liked {artist.likedSongsCount === 1 ? 'song' : 'songs'}
                </span>
              </span>
              {artist.qualifyingAlbumsCount > 0 ? (
                <span className="missingHint">
                  {artist.qualifyingAlbumsCount}{' '}
                  {artist.qualifyingAlbumsCount === 1 ? 'album' : 'albums'}
                </span>
              ) : artist.eraSpan !== '—' ? (
                <span className="missingHint">{artist.eraSpan}</span>
              ) : null}
            </div>
            <div className="progressBar">
              <div className="progressFill" style={{ width: `${barPct}%` }} />
            </div>
          </div>

          <div className="metaBadges">
            {artist.topTracksCount > 0 && (
              <span className="metaBadge flame">
                🔥 {artist.topTracksCount} Top 50
              </span>
            )}
            {artist.qualifyingAlbumsCount > 0 &&
              artist.catalogCompletionProportion > 0 && (
                <span className="metaBadge merged">
                  {Math.round(artist.catalogCompletionProportion * 100)}% album
                  avg
                </span>
              )}
            <span className="expandToggleLabel">Inspect →</span>
          </div>
        </div>
      </div>
    </div>
  )
}

interface ArtistsGridViewProps {
  artists: RankedArtist[]
  maxLikedSongsCount: number
  visibleCount: number
  onShowMore: () => void
  gridColumns: number
  searchQuery: string
  onSelectArtist: (artistKey: string) => void
  onHydrateArtistImages?: (artistIds: string[]) => Promise<void>
}

function ArtistsGridView({
  artists,
  maxLikedSongsCount,
  visibleCount,
  onShowMore,
  gridColumns,
  searchQuery,
  onSelectArtist,
  onHydrateArtistImages,
}: ArtistsGridViewProps) {
  const visibleArtists = useMemo(
    () => artists.slice(0, visibleCount),
    [artists, visibleCount],
  )

  useEffect(() => {
    if (!onHydrateArtistImages) return
    const missingIds = visibleArtists
      .filter(
        (a) =>
          !a.artistImageUrl &&
          a.artistId &&
          a.artistId !== a.artistKey &&
          /^[A-Za-z0-9]{10,}$/.test(a.artistId),
      )
      .map((a) => a.artistId)
    if (missingIds.length > 0) {
      void onHydrateArtistImages(missingIds)
    }
  }, [visibleArtists, onHydrateArtistImages])

  if (artists.length === 0) {
    return (
      <div className="card emptyState">
        <h3>No artists match your filter</h3>
        <p className="muted">
          {searchQuery
            ? `No artists matched "${searchQuery}". Try clearing your search query.`
            : 'No liked songs found in your library.'}
        </p>
      </div>
    )
  }

  const gridInterval = gridColumns * 2

  return (
    <div className="artistViewWrap">
      <div
        className={`albumsGridCards cols-${gridColumns}`}
        style={
          {
            '--grid-cols': gridColumns,
          } as CSSProperties
        }
      >
        {visibleArtists.map((artist, idx) => {
          const rank = idx + 1
          const showBrandBreak =
            rank % gridInterval === 0 ||
            (rank === visibleArtists.length &&
              visibleArtists.length < gridInterval)
          return (
            <Fragment key={artist.artistKey}>
              <ArtistGridCard
                artist={artist}
                rank={rank}
                maxLikedSongsCount={maxLikedSongsCount}
                onSelect={() => onSelectArtist(artist.artistKey)}
              />
              {showBrandBreak && (
                <BrandSignatureRow
                  variant="grid"
                  index={Math.floor(rank / gridInterval)}
                />
              )}
            </Fragment>
          )
        })}
      </div>

      {artists.length > visibleCount && (
        <div className="showMoreArtistsRow">
          <button
            type="button"
            className="button secondary"
            onClick={onShowMore}
          >
            Show More Artists (showing {visibleArtists.length} of{' '}
            {artists.length})
          </button>
        </div>
      )}
    </div>
  )
}

interface ArtistDetailViewProps {
  artist: RankedArtist
  artistRank: number
  artistGroup: ArtistGroupSummary | null
  detailTab: 'songs' | 'albums'
  onChangeDetailTab: (tab: 'songs' | 'albums') => void
  onBack: () => void
  gridColumns: number
  expandedAlbumKey: string | null
  onToggleExpand: (album: ScoredAlbum) => void
  trackFilter: 'all' | 'liked' | 'missing'
  onChangeTrackFilter: (f: 'all' | 'liked' | 'missing') => void
  hydratingAlbumId: string | null
  onHydrateAlbum?: (albumId: string) => Promise<void>
  onHydrateArtistImages?: (artistIds: string[]) => Promise<void>
  onOpenDownloadModal: (initialMode: ArtistExportMode) => void
}

function ArtistDetailView({
  artist,
  artistRank,
  artistGroup,
  detailTab,
  onChangeDetailTab,
  onBack,
  gridColumns,
  expandedAlbumKey,
  onToggleExpand,
  trackFilter,
  onChangeTrackFilter,
  hydratingAlbumId,
  onHydrateAlbum,
  onHydrateArtistImages,
  onOpenDownloadModal,
}: ArtistDetailViewProps) {
  const [avatarFailed, setAvatarFailed] = useState(false)

  useEffect(() => {
    setAvatarFailed(false)
    if (
      !artist.artistImageUrl &&
      onHydrateArtistImages &&
      artist.artistId &&
      artist.artistId !== artist.artistKey &&
      /^[A-Za-z0-9]{10,}$/.test(artist.artistId)
    ) {
      void onHydrateArtistImages([artist.artistId])
    }
  }, [artist.artistId, artist.artistKey, artist.artistImageUrl, onHydrateArtistImages])

  const hasAvatar = Boolean(artist.artistImageUrl) && !avatarFailed
  const gridInterval = gridColumns * 2
  const catalogPct = Math.round(artist.catalogCompletionProportion * 100)
  const activeTab =
    detailTab === 'albums' && artist.albums.length > 0 ? 'albums' : 'songs'

  return (
    <div className="artistViewWrap">
      <div className="artistBackBar">
        <button
          type="button"
          className="button secondary small"
          onClick={onBack}
        >
          ← Back to All Artists
        </button>
      </div>

      {/* Artist Spotlight Card */}
      <div className="card artistSpotlightCard">
        <div className="artistSpotlightHeader">
          <div className="artistSpotlightIdentity">
            {hasAvatar ? (
              <img
                src={artist.artistImageUrl}
                alt={artist.artistName}
                className="artistSpotlightAvatar"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <div
                className="artistSpotlightAvatarFallback"
                style={{
                  background: getArtistFallbackGradient(artist.artistName),
                }}
              >
                {getArtistInitials(artist.artistName)}
              </div>
            )}
            <div>
              <div className="userBadgeRow">
                <span className="heroBadge">
                  #{artistRank} BY LIKED SONGS
                </span>
                {artist.eraSpan !== '—' && (
                  <span className="metaBadge merged">Era {artist.eraSpan}</span>
                )}
                {artistGroup && (
                  <span className="metaBadge noSkip">
                    Best Album Global #{artistGroup.bestGlobalRank}
                  </span>
                )}
              </div>
              <h3 className="dashTitle">{artist.artistName}</h3>
              <p className="muted">
                <strong>{artist.likedSongsCount}</strong> liked{' '}
                {artist.likedSongsCount === 1 ? 'song' : 'songs'}
                {artist.qualifyingAlbumsCount > 0 && (
                  <>
                    {' '}
                    • {artist.qualifyingAlbumsCount} qualifying{' '}
                    {artist.qualifyingAlbumsCount === 1 ? 'album' : 'albums'}
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="artistSpotlightActions">
            <a
              href={artist.artistSpotifyUrl}
              target="_blank"
              rel="noreferrer"
              className="button secondary small"
              style={{ textDecoration: 'none' }}
            >
              Open Artist in Spotify ↗
            </a>
            {artistGroup && (
              <>
                <button
                  type="button"
                  className="button small"
                  onClick={() => onOpenDownloadModal('cards')}
                >
                  ⊞ Download Artist Card
                </button>
                <button
                  type="button"
                  className="button shareDownloadBtn"
                  onClick={() => onOpenDownloadModal('custom-tier')}
                >
                  🏆 Rank &amp; Download Tiers
                </button>
              </>
            )}
          </div>
        </div>

        <div className="kpiGrid">
          <div className="kpiCard">
            <div className="kpiValue accentGreen">
              {artist.likedSongsCount}
            </div>
            <div className="kpiLabel">Liked Songs</div>
          </div>
          <div className="kpiCard">
            <div className="kpiValue accentPurple">
              {artist.topTracksCount}
            </div>
            <div className="kpiLabel">Spotify Top 50 Hits</div>
          </div>
          <div className="kpiCard">
            <div className="kpiValue">{artist.qualifyingAlbumsCount}</div>
            <div className="kpiLabel">Qualifying Albums</div>
          </div>
          <div className="kpiCard">
            <div className="kpiValue">
              {artistGroup ? `${catalogPct}%` : artist.eraSpan}
            </div>
            <div className="kpiLabel">
              {artistGroup
                ? `Catalog Completion (${artistGroup.totalLikedTracks}/${artistGroup.totalCatalogTracks})`
                : 'Era in Library'}
            </div>
          </div>
        </div>

        {artist.topTracksList.length > 0 && (
          <div className="artistTopTracksStrip">
            <span className="artistTopTracksLabel">
              🔥 Heavy Rotation by {artist.artistName}:
            </span>
            {artist.topTracksList.slice(0, 6).map((t) => (
              <span key={t.trackId} className="topTrackPill">
                #{t.bestRank} {t.trackName}
                {t.albumName ? ` (${t.albumName})` : ''}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Sub-tabs: Liked Songs vs Albums */}
      {artist.albums.length > 0 && (
        <div className="artistDetailTabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'songs'}
            className={`segBtn ${activeTab === 'songs' ? 'active' : ''}`}
            onClick={() => onChangeDetailTab('songs')}
          >
            💚 Liked Songs ({artist.likedSongsCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'albums'}
            className={`segBtn ${activeTab === 'albums' ? 'active' : ''}`}
            onClick={() => onChangeDetailTab('albums')}
          >
            💿 Qualifying Albums ({artist.albums.length})
          </button>
        </div>
      )}

      {activeTab === 'songs' ? (
        <div className="card artistLikedSongsCard">
          <ul className="artistLikedSongsList">
            {artist.likedTracks.map((t, idx) => (
              <li key={t.trackId} className="artistLikedSongRow">
                <span className="artistSongIndex">{idx + 1}</span>
                {t.albumCoverUrl ? (
                  <img
                    src={t.albumCoverUrl}
                    alt={t.albumName}
                    className="artistSongThumb"
                    loading="lazy"
                    onError={(e) =>
                      handleAlbumCoverError(e, t.albumFallbackCoverUrl)
                    }
                  />
                ) : (
                  <div className="artistSongThumbFallback">🎵</div>
                )}
                <div className="artistSongMain">
                  <div className="artistSongTitle">
                    <span>{t.name}</span>
                    {t.topTrackInfo && (
                      <span className="metaBadge flame">
                        🔥 Top #{t.topTrackInfo.bestRank}
                      </span>
                    )}
                  </div>
                  <div className="artistSongMeta">
                    <span>{t.albumName}</span>
                    {t.releaseYear && (
                      <>
                        <span className="dot">•</span>
                        <span>{t.releaseYear}</span>
                      </>
                    )}
                    {t.addedAt && (
                      <>
                        <span className="dot">•</span>
                        <span>Liked {formatDateShort(t.addedAt)}</span>
                      </>
                    )}
                  </div>
                </div>
                <span className="artistSongDur">
                  {formatDuration(t.durationMs)}
                </span>
                {t.spotifyUrl && (
                  <a
                    href={t.spotifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="trackExtLink"
                    title="Open song in Spotify"
                  >
                    ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div
          className={`albumsGridCards cols-${gridColumns}`}
          style={
            {
              '--grid-cols': gridColumns,
            } as CSSProperties
          }
        >
          {artist.albums.map(({ album, globalRank, artistRank: albRank }, idx) => {
            const pos = idx + 1
            const showBrandBreak =
              pos % gridInterval === 0 ||
              (pos === artist.albums.length &&
                artist.albums.length < gridInterval)
            const sharePct =
              artistGroup && artistGroup.totalLikedTracks > 0
                ? Math.round(
                    (album.likedCount / artistGroup.totalLikedTracks) * 100,
                  )
                : 0
            const scoreDelta = artistGroup
              ? album.finalScore - artistGroup.averageScore
              : 0
            return (
              <Fragment key={album.key}>
                <AlbumGridCard
                  album={album}
                  rank={albRank}
                  isExpanded={expandedAlbumKey === album.key}
                  onToggleExpand={() => onToggleExpand(album)}
                  trackFilter={trackFilter}
                  onChangeTrackFilter={onChangeTrackFilter}
                  isHydrating={hydratingAlbumId === album.albumId}
                  onHydrateAlbum={
                    onHydrateAlbum
                      ? () => onHydrateAlbum(album.albumId)
                      : undefined
                  }
                  artistContext={{
                    artistRank: albRank,
                    globalRank,
                    sharePct,
                    scoreDelta,
                  }}
                />
                {showBrandBreak && (
                  <BrandSignatureRow
                    variant="grid"
                    index={Math.floor(pos / gridInterval)}
                  />
                )}
              </Fragment>
            )
          })}
        </div>
      )}
    </div>
  )
}

interface ArtistDownloadModalProps {
  artistSummary: ArtistGroupSummary
  mode: ArtistExportMode
  onChangeMode: (mode: ArtistExportMode) => void
  tiers: CustomArtistTierMap
  onChangeTiers: (next: CustomArtistTierMap) => void
  isExporting: boolean
  isMobileDevice: boolean
  onClose: () => void
  onExport: (mode: ArtistExportMode, tiersToUse?: CustomArtistTierMap) => void
}

function ArtistDownloadModal({
  artistSummary,
  mode,
  onChangeMode,
  tiers,
  onChangeTiers,
  isExporting,
  isMobileDevice,
  onClose,
  onExport,
}: ArtistDownloadModalProps) {
  const [draggedAlbum, setDraggedAlbum] = useState<{
    albumKey: string
    fromTier: TierLetter
  } | null>(null)
  const [dragOverTier, setDragOverTier] = useState<TierLetter | null>(null)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const moveAlbumToTier = (
    albumKey: string,
    fromTier: TierLetter,
    toTier: TierLetter,
  ) => {
    if (fromTier === toTier) return
    const next: CustomArtistTierMap = {
      S: [...tiers.S],
      A: [...tiers.A],
      B: [...tiers.B],
      C: [...tiers.C],
      D: [...tiers.D],
      F: [...tiers.F],
    }
    const idx = next[fromTier].findIndex((a) => a.key === albumKey)
    if (idx === -1) return
    const [item] = next[fromTier].splice(idx, 1)
    next[toTier].push(item)
    onChangeTiers(next)
  }

  const reorderWithinTier = (
    tier: TierLetter,
    albumKey: string,
    direction: -1 | 1,
  ) => {
    const list = [...tiers[tier]]
    const idx = list.findIndex((a) => a.key === albumKey)
    const targetIdx = idx + direction
    if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return
    const [item] = list.splice(idx, 1)
    list.splice(targetIdx, 0, item)
    onChangeTiers({
      ...tiers,
      [tier]: list,
    })
  }

  const applyPresetByPctLiked = () => {
    const sorted = [...artistSummary.albums]
      .map((e) => e.album)
      .sort(
        (a, b) =>
          b.proportionLiked - a.proportionLiked || b.likedCount - a.likedCount,
      )
    const next: CustomArtistTierMap = { S: [], A: [], B: [], C: [], D: [], F: [] }
    for (const album of sorted) {
      const pct = Math.round(album.proportionLiked * 100)
      if (pct >= 100) next.S.push(album)
      else if (pct >= 85) next.A.push(album)
      else if (pct >= 70) next.B.push(album)
      else if (pct >= 55) next.C.push(album)
      else if (pct >= 40) next.D.push(album)
      else next.F.push(album)
    }
    onChangeTiers(next)
  }

  const applyPresetAllSTier = () => {
    onChangeTiers({
      S: artistSummary.albums.map((e) => e.album),
      A: [],
      B: [],
      C: [],
      D: [],
      F: [],
    })
  }

  const catalogPct = Math.round(artistSummary.catalogCompletionProportion * 100)

  return (
    <div
      className="modalOverlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="card artistDownloadModal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="artistDownloadModalTitle"
      >
        <div className="modalHeader">
          <div>
            <span className="heroBadge">1:1 SHARE IMAGE • 2880×2880 PNG</span>
            <h3 id="artistDownloadModalTitle" className="modalTitle">
              Share {artistSummary.artistName}
            </h3>
            <p className="muted" style={{ fontSize: 13 }}>
              Choose how you want to format {artistSummary.artistName}&apos;s
              discography before downloading with your joint logo signature.
            </p>
          </div>
          <button
            type="button"
            className="button secondary small modalCloseBtn"
            onClick={onClose}
            aria-label="Close download dialog"
          >
            ✕
          </button>
        </div>

        <div className="modalModeTabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cards'}
            className={`modalModeTab ${mode === 'cards' ? 'active' : ''}`}
            onClick={() => onChangeMode('cards')}
          >
            <strong>⊞ Standard Artist Card Layout</strong>
            <span>
              Discography bento grid + artist metadata spotlight &amp; joint
              signature
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'custom-tier'}
            className={`modalModeTab ${mode === 'custom-tier' ? 'active' : ''}`}
            onClick={() => onChangeMode('custom-tier')}
          >
            <strong>🏆 Custom Artist Tier Ranking</strong>
            <span>
              Arrange albums in S–F tiers &amp; download a shareable tier list
              to compare with friends
            </span>
          </button>
        </div>

        {mode === 'cards' ? (
          <div className="modalCardsPreview">
            <div className="modalPreviewSummary">
              <div className="modalPreviewRow">
                <span className="metaBadge merged">
                  🎤 {artistSummary.artistName}
                </span>
                <span className="metaBadge noSkip">
                  {catalogPct}% Catalog Liked ({artistSummary.totalLikedTracks}/
                  {artistSummary.totalCatalogTracks})
                </span>
                <span className="metaBadge flame">
                  Era {artistSummary.eraSpan}
                </span>
              </div>
              <p className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
                Generates a high-resolution 1:1 card featuring{' '}
                <strong>{artistSummary.artistName}</strong>&apos;s spotlight
                metadata banner (Catalog %, Average vs. Peak Score, Top 50 Hits),{' '}
                up to {Math.min(9, artistSummary.albums.length)} album cards with
                Artist Rank, Global Rank &amp; Score Delta tags, and your joint
                RovA signature.
              </p>
              <div>
                <button
                  type="button"
                  className="textLinkBtn"
                  onClick={() => onChangeMode('custom-tier')}
                >
                  Want to rank {artistSummary.artistName}&apos;s albums in S–F
                  tiers instead? Switch to Custom Tier Ranking →
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="customTierEditorWrap">
            <div className="customTierPresetsRow">
              <span className="controlHeading">Quick Presets:</span>
              <button
                type="button"
                className="button secondary small"
                onClick={() =>
                  onChangeTiers(buildDefaultArtistTierMap(artistSummary))
                }
              >
                Auto-fill by My Scores
              </button>
              <button
                type="button"
                className="button secondary small"
                onClick={applyPresetByPctLiked}
              >
                Auto-fill by % Liked
              </button>
              <button
                type="button"
                className="button secondary small"
                onClick={applyPresetAllSTier}
              >
                Put All in S Tier
              </button>
              <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>
                Drag cards between rows or tap S–F buttons
              </span>
            </div>

            <div className="customTierBuilder">
              {TIER_LETTER_LIST.map((tierLetter) => {
                const list = tiers[tierLetter] ?? []
                return (
                  <div
                    key={tierLetter}
                    className={`customTierRow tier-${tierLetter.toLowerCase()} ${dragOverTier === tierLetter ? 'dragOver' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault()
                      if (dragOverTier !== tierLetter) {
                        setDragOverTier(tierLetter)
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverTier === tierLetter) setDragOverTier(null)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      setDragOverTier(null)
                      if (draggedAlbum) {
                        moveAlbumToTier(
                          draggedAlbum.albumKey,
                          draggedAlbum.fromTier,
                          tierLetter,
                        )
                        setDraggedAlbum(null)
                      }
                    }}
                  >
                    <div className="customTierBadgeCol">
                      <div className="tierLetterBadge smallBadge">
                        {tierLetter}
                      </div>
                      <span className="tierMetaSub">
                        {list.length} {list.length === 1 ? 'alb' : 'albs'}
                      </span>
                    </div>

                    <div className="customTierDropZone">
                      {list.length === 0 ? (
                        <div className="customTierEmptyHint">
                          Drop album here or tap &ldquo;{tierLetter}&rdquo; on any
                          album
                        </div>
                      ) : (
                        list.map((album, idx) => {
                          const pct = Math.round(album.proportionLiked * 100)
                          return (
                            <div
                              key={album.key}
                              draggable
                              onDragStart={() =>
                                setDraggedAlbum({
                                  albumKey: album.key,
                                  fromTier: tierLetter,
                                })
                              }
                              onDragEnd={() => {
                                setDraggedAlbum(null)
                                setDragOverTier(null)
                              }}
                              className="customTierAlbumCard"
                            >
                              <div className="customTierAlbumTop">
                                {album.coverUrl ? (
                                  <img
                                    src={album.coverUrl}
                                    alt={album.name}
                                    className="customTierThumb"
                                    onError={(e) =>
                                      handleAlbumCoverError(
                                        e,
                                        album.fallbackCoverUrl,
                                      )
                                    }
                                  />
                                ) : (
                                  <div className="customTierThumbFallback">
                                    💿
                                  </div>
                                )}
                                <div className="customTierAlbumInfo">
                                  <div
                                    className="customTierAlbumTitle"
                                    title={album.name}
                                  >
                                    {album.name}
                                  </div>
                                  <div className="customTierAlbumMeta">
                                    {album.releaseYear} • {pct}% liked
                                  </div>
                                </div>
                              </div>
                              <div className="customTierCardControls">
                                <div className="tierAssignBtns">
                                  {TIER_LETTER_LIST.map((targetTier) => (
                                    <button
                                      type="button"
                                      key={targetTier}
                                      className={`tierAssignBtn ${targetTier === tierLetter ? 'active' : ''}`}
                                      onClick={() =>
                                        moveAlbumToTier(
                                          album.key,
                                          tierLetter,
                                          targetTier,
                                        )
                                      }
                                      title={`Move to ${targetTier} tier`}
                                    >
                                      {targetTier}
                                    </button>
                                  ))}
                                </div>
                                <div className="tierOrderBtns">
                                  <button
                                    type="button"
                                    className="tierOrderBtn"
                                    disabled={idx === 0}
                                    onClick={() =>
                                      reorderWithinTier(
                                        tierLetter,
                                        album.key,
                                        -1,
                                      )
                                    }
                                    title="Move left within tier"
                                    aria-label={`Move ${album.name} left`}
                                  >
                                    ◀
                                  </button>
                                  <button
                                    type="button"
                                    className="tierOrderBtn"
                                    disabled={idx === list.length - 1}
                                    onClick={() =>
                                      reorderWithinTier(tierLetter, album.key, 1)
                                    }
                                    title="Move right within tier"
                                    aria-label={`Move ${album.name} right`}
                                  >
                                    ▶
                                  </button>
                                </div>
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <div className="modalFooter">
          <button
            type="button"
            className="button secondary"
            onClick={onClose}
            disabled={isExporting}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button shareDownloadBtn"
            disabled={isExporting}
            onClick={() => onExport(mode, tiers)}
          >
            <span>
              {isExporting
                ? 'Rendering 1:1 PNG…'
                : mode === 'cards'
                  ? isMobileDevice
                    ? '⬆ Save 1:1 Artist Card'
                    : '⬇ Download 1:1 Artist Card PNG'
                  : isMobileDevice
                    ? '⬆ Save Custom 1:1 Artist Tier'
                    : '⬇ Download Custom 1:1 Artist Tier PNG'}
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}

interface MobileSaveImageModalProps {
  preview: MobileSavePreviewData
  onClose: () => void
}

function MobileSaveImageModal({ preview, onClose }: MobileSaveImageModalProps) {
  const [isSharing, setIsSharing] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const handleNativeSaveToPhotos = async () => {
    if (!preview.file || isSharing) return
    try {
      setIsSharing(true)
      const outcome = await shareImageFile(preview.file)
      if (outcome === 'shared') {
        onClose()
      }
    } finally {
      setIsSharing(false)
    }
  }

  return (
    <div
      className="modalOverlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="card mobileSaveModal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobileSaveModalTitle"
      >
        <div className="modalHeader">
          <div>
            <span className="heroBadge">1:1 IMAGE READY • SAVE TO PHOTOS</span>
            <h3 id="mobileSaveModalTitle" className="modalTitle">
              Save to Photos
            </h3>
          </div>
          <button
            type="button"
            className="button secondary small modalCloseBtn"
            onClick={onClose}
            aria-label="Close save image dialog"
          >
            ✕
          </button>
        </div>

        <p className="mobileSaveHint">
          {preview.canNativeShare && preview.file
            ? 'Tap Save to Photos and select "Save Image" in the share menu, or press and hold the image below to save it directly to your Photos library.'
            : 'Press and hold the image below, then choose "Save to Photos" to add it directly to your Photos library.'}
        </p>

        {preview.previewUrl && (
          <div className="mobileSavePreviewFrame">
            <img
              src={preview.previewUrl}
              alt={`${preview.spec.layoutBadge} 1:1 share image`}
              className="mobileSavePreviewImg"
            />
          </div>
        )}

        <div className="mobileSaveActions">
          {preview.canNativeShare && preview.file && (
            <button
              type="button"
              className="button spotifyBtn"
              disabled={isSharing}
              onClick={() => void handleNativeSaveToPhotos()}
            >
              {isSharing ? 'Opening Share Sheet…' : '⬆ Save to Photos'}
            </button>
          )}
          <button
            type="button"
            className="button secondary"
            onClick={() =>
              downloadImageBlob(
                preview.blob,
                preview.spec.filename,
                preview.previewUrl,
              )
            }
          >
            ⬇ Download File
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={onClose}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

function TopSongsView({
  timeRange,
  filterChip,
  onChangeFilterChip,
  windowData,
  onRefreshLibrary,
}: {
  timeRange: TopTrackTimeRange
  filterChip: SongFilterChip
  onChangeFilterChip: (chip: SongFilterChip) => void
  windowData: SongWindowData
  onRefreshLibrary?: () => void
}) {
  const [songQuery, setSongQuery] = useState<string>('')

  const activeWindowMeta =
    TOP_SONG_WINDOWS.find((w) => w.id === timeRange) ?? TOP_SONG_WINDOWS[0]

  const filterChips: { id: SongFilterChip; label: string }[] = useMemo(() => {
    if (timeRange === 'long_term') {
      return [
        { id: 'all', label: `All (${windowData.total})` },
        { id: 'evergreen', label: `Evergreen (${windowData.evergreenCount})` },
        {
          id: 'active',
          label: `Still Active (${windowData.stillInRotationCount})`,
        },
        {
          id: 'archive',
          label: `All-Time Only (${windowData.allTimeOnlyCount})`,
        },
        { id: 'unliked', label: `Not Liked (${windowData.unlikedCount})` },
      ]
    }
    if (timeRange === 'medium_term') {
      return [
        { id: 'all', label: `All (${windowData.total})` },
        { id: 'evergreen', label: `Evergreen (${windowData.evergreenCount})` },
        {
          id: 'active',
          label: `Still in 4w (${windowData.holdingInto4wCount})`,
        },
        {
          id: 'fresh',
          label: `New vs All-Time (${windowData.newVsAllTimeCount})`,
        },
        { id: 'unliked', label: `Not Liked (${windowData.unlikedCount})` },
      ]
    }
    return [
      { id: 'all', label: `All (${windowData.total})` },
      {
        id: 'fresh',
        label: `Fresh Arrivals (${windowData.freshArrivalsCount})`,
      },
      { id: 'climbers', label: `Climbing ↑ (${windowData.climbersCount})` },
      { id: 'evergreen', label: `Evergreen (${windowData.evergreenCount})` },
      { id: 'unliked', label: `Not Liked (${windowData.unlikedCount})` },
    ]
  }, [timeRange, windowData])

  const filteredSongs = useMemo(() => {
    const q = songQuery.trim().toLowerCase()
    return windowData.rankedSongs.filter(
      ({ entry, rank, track, isLiked, isEvergreen }) => {
        if (filterChip === 'evergreen' && !isEvergreen) return false
        if (filterChip === 'unliked' && isLiked) return false
        if (filterChip === 'active') {
          if (
            timeRange === 'long_term' &&
            !entry.ranges.includes('medium_term') &&
            !entry.ranges.includes('short_term')
          ) {
            return false
          }
          if (
            timeRange === 'medium_term' &&
            !entry.ranges.includes('short_term')
          ) {
            return false
          }
        }
        if (
          filterChip === 'archive' &&
          (entry.ranges.includes('medium_term') ||
            entry.ranges.includes('short_term'))
        ) {
          return false
        }
        if (filterChip === 'fresh') {
          if (
            timeRange === 'short_term' &&
            (entry.ranges.includes('medium_term') ||
              entry.ranges.includes('long_term'))
          ) {
            return false
          }
          if (
            timeRange === 'medium_term' &&
            entry.ranges.includes('long_term')
          ) {
            return false
          }
        }
        if (filterChip === 'climbers') {
          const prevRank =
            entry.rankByRange?.medium_term ?? entry.rankByRange?.long_term
          if (prevRank === undefined || !(prevRank > rank)) return false
        }

        if (!q) return true
        const title = (track?.name ?? entry.normalizedTitle).toLowerCase()
        const artists = (
          track?.artists.map((a) => a.name).join(', ') ?? entry.primaryArtistName
        ).toLowerCase()
        const albumName = (track?.album.name ?? '').toLowerCase()
        return title.includes(q) || artists.includes(q) || albumName.includes(q)
      },
    )
  }, [windowData.rankedSongs, filterChip, timeRange, songQuery])

  if (windowData.rankedSongs.length === 0) {
    return (
      <div className="songsViewWrap">
        <div className="card emptyState">
          <h3>No Top Songs found for {activeWindowMeta.label}</h3>
          <p className="muted">
            Try switching to another time window or refreshing your library to
            sync the latest Top Tracks from Spotify.
          </p>
          {onRefreshLibrary && (
            <button
              type="button"
              className="button small"
              style={{ marginTop: 12 }}
              onClick={onRefreshLibrary}
            >
              ↻ Refresh Library
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="songsViewWrap">
      <div className="card songsListCard">
        <div className="songsListToolbar">
          <div
            className="songsFilterChips"
            role="group"
            aria-label="Filter songs by time status"
          >
            {filterChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={`songFilterChip ${filterChip === chip.id ? 'active' : ''}`}
                onClick={() => onChangeFilterChip(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <input
            type="search"
            className="input songsSearchBox"
            placeholder={`Filter ${activeWindowMeta.shortLabel} songs…`}
            value={songQuery}
            onChange={(e) => setSongQuery(e.target.value)}
          />
        </div>

        {filteredSongs.length === 0 ? (
          <div className="songsInlineEmpty">
            <h3>
              {songQuery.trim()
                ? `No songs match "${songQuery.trim()}"`
                : `No songs in this filter for ${activeWindowMeta.label}`}
            </h3>
            <p className="muted">
              Try clearing your search or switching back to All.
            </p>
            <button
              type="button"
              className="button secondary small"
              style={{ marginTop: 10 }}
              onClick={() => {
                setSongQuery('')
                onChangeFilterChip('all')
              }}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="songsList">
            {filteredSongs.map(({ entry, rank, track, isLiked, releaseYear }) => {
              const title = track?.name ?? entry.normalizedTitle
              const artistNames =
                track?.artists.map((a) => a.name).join(', ') ||
                entry.primaryArtistName
              const albumName = track?.album.name ?? ''
              const coverUrl =
                track?.album.images?.[1]?.url ?? track?.album.images?.[0]?.url
              const fallbackCoverUrl =
                track?.album.images?.[track.album.images.length - 1]?.url
              const spotifyUrl = track?.external_urls?.spotify
              const otherRanges = (
                ['long_term', 'medium_term', 'short_term'] as TopTrackTimeRange[]
              ).filter((r) => r !== timeRange && entry.ranges.includes(r))

              const deltaAgainstRef =
                timeRange === 'short_term' &&
                entry.rankByRange?.medium_term !== undefined
                  ? entry.rankByRange.medium_term - rank
                  : timeRange === 'medium_term' &&
                      entry.rankByRange?.long_term !== undefined
                    ? entry.rankByRange.long_term - rank
                    : null
              const deltaRefLabel =
                timeRange === 'short_term' ? 'Last 6 Months' : 'All-Time'
              const deltaRefRank =
                timeRange === 'short_term'
                  ? entry.rankByRange?.medium_term
                  : entry.rankByRange?.long_term

              return (
                <div key={entry.trackId} className="songRow">
                  <div
                    className={`songRank ${
                      rank === 1
                        ? 'top1'
                        : rank === 2
                          ? 'top2'
                          : rank === 3
                            ? 'top3'
                            : ''
                    }`}
                  >
                    #{rank}
                  </div>

                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt={albumName || title}
                      className="songCover"
                      loading="lazy"
                      onError={(e) =>
                        handleAlbumCoverError(e, fallbackCoverUrl)
                      }
                    />
                  ) : (
                    <div className="songCoverPlaceholder" aria-hidden="true">
                      🎵
                    </div>
                  )}

                  <div className="songMain">
                    <div className="songTitleRow">
                      {spotifyUrl ? (
                        <a
                          href={spotifyUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="songTitleLink"
                        >
                          {title}
                        </a>
                      ) : (
                        <span className="songTitleText">{title}</span>
                      )}
                      <span
                        className={`songLikedIcon ${isLiked ? 'liked' : 'unliked'}`}
                        title={
                          isLiked
                            ? 'In your Liked Songs'
                            : 'Not yet in your Liked Songs'
                        }
                        aria-label={
                          isLiked
                            ? 'In your Liked Songs'
                            : 'Not in your Liked Songs'
                        }
                      >
                        {isLiked ? '♥' : '♡'}
                      </span>
                    </div>
                    <div className="songMetaLine">
                      <span className="songArtists">{artistNames}</span>
                      {albumName && (
                        <>
                          <span className="songMetaDot">•</span>
                          <span className="songAlbum">{albumName}</span>
                        </>
                      )}
                      {releaseYear !== null && (
                        <>
                          <span className="songMetaDot">•</span>
                          <span className="songYear">{releaseYear}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="songRanges">
                    {timeRange === 'short_term' && otherRanges.length === 0 && (
                      <span className="songRangePill fresh">✦ Fresh arrival</span>
                    )}
                    {timeRange === 'medium_term' &&
                      !entry.ranges.includes('long_term') && (
                        <span className="songRangePill fresh">
                          New vs All-time
                        </span>
                      )}
                    {timeRange === 'long_term' && otherRanges.length === 0 && (
                      <span className="songRangePill mutedPill">
                        All-time classic
                      </span>
                    )}
                    {deltaAgainstRef !== null && deltaAgainstRef !== 0 && (
                      <span
                        className={`songRangePill ${deltaAgainstRef > 0 ? 'deltaUp' : 'deltaDown'}`}
                        title={`${deltaAgainstRef > 0 ? 'Up' : 'Down'} ${Math.abs(deltaAgainstRef)} spots from ${deltaRefLabel} (#${deltaRefRank})`}
                      >
                        {deltaAgainstRef > 0
                          ? `↑${deltaAgainstRef}`
                          : `↓${Math.abs(deltaAgainstRef)}`}
                      </span>
                    )}
                    {otherRanges.map((r) => {
                      const rRank = entry.rankByRange?.[r]
                      return (
                        <span
                          key={r}
                          className={`songRangePill ${r === 'short_term' ? 'activePulse' : ''}`}
                        >
                          {RANGE_LABELS[r]}
                          {rRank ? ` #${rRank}` : ''}
                        </span>
                      )
                    })}
                  </div>

                  <div className="songRight">
                    {track?.duration_ms ? (
                      <span className="songDuration">
                        {formatDuration(track.duration_ms)}
                      </span>
                    ) : null}
                    {spotifyUrl && (
                      <a
                        href={spotifyUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="button secondary small"
                        style={{ textDecoration: 'none' }}
                        title="Open song in Spotify"
                      >
                        ↗
                      </a>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
