// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useEffect, useRef, useState } from 'react'
import './App.css'
import freehandSignatureUrl from './assets/freehand-signature-3.png'
import brandLogoUrl from './assets/logo-transparent.png'
import { DashboardView } from './components/DashboardView'
import { LoadingView } from './components/LoadingView'
import { LoginView } from './components/LoginView'
import {
  DEFAULT_MAX_HYDRATE_ALBUMS,
  discoverAndHydrateParentAlbumsForSingles,
  fetchAlbumsBatchFull,
  fetchArtistImagesBatch,
  fetchSingleAlbumFull,
  fetchTopArtistsImages,
  fetchUserLibraryAndMetadata,
  selectCandidateAlbumIdsToHydrate,
} from './lib/spotifyApi'
import {
  SHARED_LIKED_SONGS_CACHE_TTL_MS,
  clearCachedLikedSongs,
  getCachedLikedSongs,
  setCachedLikedSongs,
} from '../../shared/likedSongsCache'
import {
  clearCachedLibraryDataset,
  getCachedHydratedAlbums,
  getCachedLibraryDataset,
  setCachedLibraryDataset,
} from './lib/libraryCache'
import {
  clearSpotifySession,
  getValidAccessToken,
  handleOAuthCallbackIfPresent,
  startSpotifyLogin,
} from './lib/spotifyAuth'
import {
  buildDemoLibraryDataset,
  hydrateDemoAlbumById,
} from './mocks/demoData'
import type { LoadingProgress, RawLibraryDataset } from './types/spotify'

type AppScreen = 'login' | 'loading' | 'dashboard'

function isSpotifyAuthOrAccessError(message: string): boolean {
  return (
    message.includes('(401)') ||
    message.includes('(403)') ||
    /not registered/i.test(message)
  )
}

const INITIAL_PROGRESS: LoadingProgress = {
  stage: 'profile',
  stageLabel: 'Connecting to Spotify Profile',
  detail: 'Connecting to your Spotify session…',
  likedFetched: 0,
  likedTotal: 0,
  albumsHydrated: 0,
  albumsTotal: 0,
  recentItems: [],
  percent: 2,
}

function hasDemoQueryParam(): boolean {
  const params = new URLSearchParams(window.location.search)
  return params.has('demo') || window.location.hash === '#demo'
}

function clearDemoQueryParam(): void {
  if (!hasDemoQueryParam()) return
  const url = new URL(window.location.href)
  url.searchParams.delete('demo')
  if (url.hash === '#demo') url.hash = ''
  window.history.replaceState(null, '', url.toString())
}

export function App() {
  const [screen, setScreen] = useState<AppScreen>('login')
  const [dataset, setDataset] = useState<RawLibraryDataset | null>(null)
  const [progress, setProgress] = useState<LoadingProgress>(INITIAL_PROGRESS)
  const [error, setError] = useState<string | null>(null)
  const demoTimerRef = useRef<number | null>(null)
  const isDemoFlowRef = useRef<boolean>(false)
  const attemptedArtistImageIdsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    let cancelled = false

    async function initAuth() {
      try {
        const url = new URL(window.location.href)
        const hasOAuthParams =
          url.searchParams.has('code') || url.searchParams.has('error')

        if (!hasOAuthParams && hasDemoQueryParam()) {
          isDemoFlowRef.current = true
          setDataset(buildDemoLibraryDataset())
          setScreen('dashboard')
          return
        }

        // If not returning from an explicit OAuth redirect, check the 24-hour IndexedDB cache first
        if (!hasOAuthParams) {
          const cached = await getCachedLibraryDataset()
          if (cached && !cancelled) {
            setDataset(cached)
            setScreen('dashboard')

            if (!cached.isDemo && cached.user?.id && cached.savedTracks.length > 0) {
              void (async () => {
                const existingShared = await getCachedLikedSongs(cached.user.id)
                if (!existingShared) {
                  const fetchedTs = Date.parse(cached.fetchedAt)
                  const remainingTtl = Number.isNaN(fetchedTs)
                    ? SHARED_LIKED_SONGS_CACHE_TTL_MS
                    : fetchedTs + SHARED_LIKED_SONGS_CACHE_TTL_MS - Date.now()
                  if (remainingTtl > 0) {
                    await setCachedLikedSongs(
                      cached.user.id,
                      cached.savedTracks,
                      remainingTtl,
                    )
                  }
                }
              })()
            }

            // Background check: if any candidate full albums (e.g. albums whose singles were liked) aren't hydrated yet, hydrate them seamlessly
            const candidateIds = selectCandidateAlbumIdsToHydrate(
              cached.savedTracks,
              DEFAULT_MAX_HYDRATE_ALBUMS,
            )
            const missingIds = candidateIds.filter(
              (id) => !cached.hydratedAlbumsMap[id],
            )
            const fromAlbumCache =
              missingIds.length > 0
                ? await getCachedHydratedAlbums(missingIds)
                : {}
            const stillMissing = missingIds.filter(
              (id) => !fromAlbumCache[id],
            )
            const activeToken = await getValidAccessToken()

            const newlyHydrated = { ...fromAlbumCache }
            if (activeToken && stillMissing.length > 0 && !cancelled) {
              const batchResult = await fetchAlbumsBatchFull(
                stillMissing,
                activeToken,
              )
              Object.assign(newlyHydrated, batchResult)
            }

            if (activeToken && !cancelled) {
              const mergedSoFar = {
                ...cached.hydratedAlbumsMap,
                ...newlyHydrated,
              }
              const discoveredParents =
                await discoverAndHydrateParentAlbumsForSingles(
                  cached.savedTracks,
                  mergedSoFar,
                  activeToken,
                )
              Object.assign(newlyHydrated, discoveredParents)
            }

            let artistImagesMap = cached.artistImagesMap
            const needsArtistImageBackfill =
              !artistImagesMap || Object.keys(artistImagesMap).length === 0
            if (activeToken && !cancelled && needsArtistImageBackfill) {
              const seededImages = await fetchTopArtistsImages(activeToken)
              const artistCounts = new Map<string, number>()
              for (const item of cached.savedTracks) {
                const creditedArtists =
                  item?.track?.artists?.length
                    ? item.track.artists
                    : item?.track?.album?.artists || []
                const seen = new Set<string>()
                for (const art of creditedArtists) {
                  if (!art?.id || seen.has(art.id)) continue
                  seen.add(art.id)
                  artistCounts.set(art.id, (artistCounts.get(art.id) || 0) + 1)
                }
              }
              const topArtistIds = Array.from(artistCounts.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 200)
                .map(([id]) => id)
                .filter((id) => !seededImages[id])
              const fetchedImages = await fetchArtistImagesBatch(
                topArtistIds,
                activeToken,
                { maxSingleFallback: 60 },
              )
              artistImagesMap = { ...seededImages, ...fetchedImages }
            }

            if (
              !cancelled &&
              (Object.keys(newlyHydrated).length > 0 ||
                (needsArtistImageBackfill &&
                  artistImagesMap &&
                  Object.keys(artistImagesMap).length > 0))
            ) {
              const updatedDataset: RawLibraryDataset = {
                ...cached,
                hydratedAlbumsMap: {
                  ...cached.hydratedAlbumsMap,
                  ...newlyHydrated,
                },
                artistImagesMap,
              }
              setDataset(updatedDataset)
              void setCachedLibraryDataset(updatedDataset)
            }
            return
          }
        }

        const token = await handleOAuthCallbackIfPresent()
        if (!token || cancelled) return

        setError(null)
        setScreen('loading')
        const data = await fetchUserLibraryAndMetadata(token, (p) => {
          if (!cancelled) setProgress(p)
        })
        if (!cancelled) {
          setDataset(data)
          setScreen('dashboard')
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err)
          if (isSpotifyAuthOrAccessError(msg)) {
            clearSpotifySession()
          }
          setError(msg)
          setScreen('login')
        }
      }
    }

    void initAuth()
    return () => {
      cancelled = true
      if (demoTimerRef.current) window.clearInterval(demoTimerRef.current)
    }
  }, [])

  const handleLoginClick = async (forceDialog = false) => {
    try {
      setError(null)
      if (forceDialog === true) {
        await clearCachedLibraryDataset()
        await clearCachedLikedSongs()
      }
      await startSpotifyLogin({ forceDialog: forceDialog === true })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleStartDemo = (withLoadingPreview: boolean) => {
    setError(null)
    isDemoFlowRef.current = true
    if (demoTimerRef.current) window.clearInterval(demoTimerRef.current)
    const demoData = buildDemoLibraryDataset()

    if (!withLoadingPreview) {
      setDataset(demoData)
      setScreen('dashboard')
      return
    }

    const likedTotal = demoData.savedTracks.length
    const halfLiked = Math.round(likedTotal / 2)
    const albumsTotal = Object.keys(demoData.hydratedAlbumsMap).length
    const topTracksCount = Object.keys(demoData.topTracksMap).length

    setScreen('loading')
    const steps: LoadingProgress[] = [
      {
        stage: 'profile',
        stageLabel: 'Connecting to Spotify Profile',
        detail: 'Authenticated as SpotKit Demo Listener…',
        likedFetched: 0,
        likedTotal,
        albumsHydrated: 0,
        albumsTotal,
        recentItems: ['Connected as SpotKit Demo Listener (Premium)'],
        percent: 12,
      },
      {
        stage: 'liked_songs',
        stageLabel: 'Scanning Your Liked Songs',
        detail: `Loaded ${halfLiked} of ${likedTotal} liked tracks…`,
        likedFetched: halfLiked,
        likedTotal,
        albumsHydrated: 0,
        albumsTotal,
        recentItems: [
          'Liked: "The Less I Know The Better" — Tame Impala (Currents)',
          'Liked: "Supercut" — Lorde (Melodrama)',
          'Connected as SpotKit Demo Listener (Premium)',
        ],
        percent: 42,
      },
      {
        stage: 'top_tracks',
        stageLabel: 'Analyzing Heavy Rotation (Top Tracks)',
        detail: 'Matching Last 4 Weeks, Last 6 Months, and All-Time Top Tracks…',
        likedFetched: likedTotal,
        likedTotal,
        albumsHydrated: 0,
        albumsTotal,
        recentItems: [
          `Indexed ${topTracksCount} Top Tracks across 4-week, 6-month, and all-time scopes`,
          'Liked: "Weird Fishes/ Arpeggi" — Radiohead (In Rainbows)',
          'Liked: "The Less I Know The Better" — Tame Impala (Currents)',
        ],
        percent: 68,
      },
      {
        stage: 'album_hydration',
        stageLabel: 'Hydrating Complete Album Tracklists',
        detail: `Fetched full tracklists for ${albumsTotal} of ${albumsTotal} candidate albums…`,
        likedFetched: likedTotal,
        likedTotal,
        albumsHydrated: albumsTotal,
        albumsTotal,
        recentItems: [
          'Hydrated tracklist: Imaginal Disk (15 tracks)',
          'Hydrated tracklist: Blonde (17 tracks)',
          'Hydrated tracklist: Currents (13 tracks)',
        ],
        percent: 90,
      },
      {
        stage: 'scoring',
        stageLabel: 'Computing Album Scores & Rankings',
        detail:
          'Merging Deluxe editions, cross-examining singles & calculating Bayesian scores…',
        likedFetched: likedTotal,
        likedTotal,
        albumsHydrated: albumsTotal,
        albumsTotal,
        recentItems: [
          'Merged Currents + Currents (Deluxe B-Sides & Remixes) & BRAT editions',
          'Cross-examined 3 standalone Chris Lake singles into Chemistry',
          'Hydrated tracklist: Imaginal Disk (15 tracks)',
        ],
        percent: 100,
      },
    ]

    let idx = 0
    setProgress(steps[0])
    demoTimerRef.current = window.setInterval(() => {
      idx += 1
      if (idx < steps.length) {
        setProgress(steps[idx])
      } else {
        if (demoTimerRef.current) window.clearInterval(demoTimerRef.current)
        setDataset(demoData)
        setScreen('dashboard')
      }
    }, 520)
  }

  const handleCancelLoading = async () => {
    if (demoTimerRef.current) window.clearInterval(demoTimerRef.current)
    if (isDemoFlowRef.current || dataset?.isDemo || hasDemoQueryParam()) {
      isDemoFlowRef.current = false
      clearDemoQueryParam()
      const cached = await getCachedLibraryDataset().catch(() => null)
      if (cached) {
        setDataset(cached)
        setScreen('dashboard')
        return
      }
      setDataset(null)
    }
    setScreen('login')
  }

  const handleLogout = async () => {
    if (demoTimerRef.current) window.clearInterval(demoTimerRef.current)
    if (dataset?.isDemo) {
      // Leaving the demo should never sign a connected user out or wipe cached library data.
      isDemoFlowRef.current = false
      clearDemoQueryParam()
      const cached = await getCachedLibraryDataset().catch(() => null)
      if (cached) {
        setDataset(cached)
        setScreen('dashboard')
        return
      }
      const token = await getValidAccessToken().catch(() => null)
      if (token) {
        try {
          setError(null)
          setProgress(INITIAL_PROGRESS)
          setScreen('loading')
          const data = await fetchUserLibraryAndMetadata(token, (p) => {
            setProgress(p)
          })
          setDataset(data)
          setScreen('dashboard')
          return
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          if (isSpotifyAuthOrAccessError(msg)) {
            clearSpotifySession()
          }
          setError(msg)
        }
      }
      setDataset(null)
      setScreen('login')
      return
    }
    isDemoFlowRef.current = false
    attemptedArtistImageIdsRef.current.clear()
    clearSpotifySession()
    void clearCachedLibraryDataset()
    void clearCachedLikedSongs()
    setDataset(null)
    setScreen('login')
  }

  const handleRefreshLibrary = async () => {
    if (dataset?.isDemo) {
      handleStartDemo(true)
      return
    }
    try {
      setError(null)
      attemptedArtistImageIdsRef.current.clear()
      await clearCachedLibraryDataset()
      await clearCachedLikedSongs()
      const token = await getValidAccessToken()
      if (!token) {
        await startSpotifyLogin()
        return
      }
      setProgress(INITIAL_PROGRESS)
      setScreen('loading')
      const data = await fetchUserLibraryAndMetadata(
        token,
        (p) => {
          setProgress(p)
        },
        { skipLikedSongsCache: true },
      )
      setDataset(data)
      setScreen('dashboard')
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (isSpotifyAuthOrAccessError(msg)) {
        clearSpotifySession()
      }
      setError(msg)
      setScreen('login')
    }
  }

  const handleHydrateAlbumOnDemand = async (albumId: string) => {
    if (!dataset || dataset.hydratedAlbumsMap[albumId]) return
    if (dataset.isDemo) {
      const demoAlbum = await hydrateDemoAlbumById(albumId)
      if (!demoAlbum) return
      setDataset((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          hydratedAlbumsMap: {
            ...prev.hydratedAlbumsMap,
            [albumId]: demoAlbum,
          },
        }
      })
      return
    }
    const token = await getValidAccessToken()
    if (!token) return
    const fullAlbum = await fetchSingleAlbumFull(albumId, token)
    setDataset((prev) => {
      if (!prev) return prev
      const next: RawLibraryDataset = {
        ...prev,
        hydratedAlbumsMap: {
          ...prev.hydratedAlbumsMap,
          [albumId]: fullAlbum,
        },
      }
      void setCachedLibraryDataset(next)
      return next
    })
  }

  const handleHydrateArtistImagesOnDemand = async (artistIds: string[]) => {
    if (!dataset || dataset.isDemo) return
    const existing = dataset.artistImagesMap ?? {}
    const idsToFetch = Array.from(
      new Set(
        artistIds.filter(
          (id) =>
            Boolean(id) &&
            !existing[id] &&
            !attemptedArtistImageIdsRef.current.has(id),
        ),
      ),
    ).slice(0, 40)

    if (idsToFetch.length === 0) return
    const token = await getValidAccessToken()
    if (!token) return

    for (const id of idsToFetch) {
      attemptedArtistImageIdsRef.current.add(id)
    }

    const fetched = await fetchArtistImagesBatch(idsToFetch, token, {
      maxSingleFallback: idsToFetch.length,
    })
    if (Object.keys(fetched).length === 0) return

    setDataset((prev) => {
      if (!prev) return prev
      const next: RawLibraryDataset = {
        ...prev,
        artistImagesMap: {
          ...(prev.artistImagesMap ?? {}),
          ...fetched,
        },
      }
      void setCachedLibraryDataset(next)
      return next
    })
  }

  return (
    <div className="appShell">
      <header className="appHeader">
        <div className="headerRow">
          <div className="headerBrandGroup">
            <div>
              <div className="brandTitle">
                <span className="brandAccent">SpotKit</span> / Top Music
              </div>
              <div className="brandSubtitle">
                Rank your favourite albums by proportion of Liked Songs &amp;
                listening metadata
              </div>
            </div>
          </div>
          <div className="brandBreakLogos" aria-label="Rohan Varshney Signature Mark">
            <img
              src={brandLogoUrl}
              alt="RovA Logo"
              className="brandLogoImg"
            />
            <span className="brandBreakDot">•</span>
            <img
              src={freehandSignatureUrl}
              alt="RovA Hand Signature"
              className="brandSignatureImg"
            />
          </div>
          <div className="row headerActions">
            {!dataset?.isDemo && (
              <button
                type="button"
                className="button demoBtn small"
                onClick={() => handleStartDemo(false)}
                title="Explore Top Music offline with a mock library — your Spotify session and cache are not touched"
              >
                ▶ Interactive Demo
              </button>
            )}
            <a
              href="../"
              className="button secondary small"
              style={{ textDecoration: 'none' }}
            >
              ← SpotKit Hub
            </a>
          </div>
        </div>
      </header>

      <main className="appMain">
        {screen === 'login' && (
          <LoginView
            onLoginClick={handleLoginClick}
            onStartDemo={handleStartDemo}
            error={error}
          />
        )}

        {screen === 'loading' && (
          <LoadingView
            progress={progress}
            onCancel={() => void handleCancelLoading()}
          />
        )}

        {screen === 'dashboard' && dataset && (
          <DashboardView
            dataset={dataset}
            onLogout={() => void handleLogout()}
            onStartDemo={() => handleStartDemo(false)}
            onConnectRealSpotify={() => {
              void handleLoginClick(false)
            }}
            onRefreshLibrary={handleRefreshLibrary}
            onHydrateAlbum={handleHydrateAlbumOnDemand}
            onHydrateArtistImages={handleHydrateArtistImagesOnDemand}
          />
        )}
      </main>
    </div>
  )
}

export default App
