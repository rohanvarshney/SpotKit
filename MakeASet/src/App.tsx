// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useEffect, useRef, useState } from 'react'
import './App.css'
import freehandSignatureUrl from './assets/freehand-signature-3.png'
import brandLogoUrl from './assets/logo-transparent.png'
import { AnalysisView } from './components/AnalysisView'
import { FinalTracklistView } from './components/FinalTracklistView'
import { LoginView } from './components/LoginView'
import { MashupFinderView } from './components/MashupFinderView'
import { ModeToggle } from './components/ModeToggle'
import { PlaylistResultView } from './components/PlaylistResultView'
import { SequencingView } from './components/SequencingView'
import { SetBuilderView } from './components/SetBuilderView'
import { SourceDialogView } from './components/SourceDialogView'
import {
  camelotToPitchAndMode,
  parseTrackId,
  rankRemainingTracksByCohesion,
} from './lib/camelotEngine'
import {
  evaluateTrackSequence,
  findBestInsertionPosition,
  sequencePlaylist,
} from './lib/djSequencer'
import { clearCachedLikedSongs } from '../../shared/likedSongsCache'
import {
  clearCachedCrates,
  getActiveCachedCrate,
  getCachedAnalyzedCrate,
  setCachedAnalyzedCrate,
  setCachedTrackFeatures,
  updateActiveCacheMeta,
} from './lib/crateCache'
import {
  InsufficientScopeError,
  createSpotifyPlaylistFromSet,
  fetchAndAnalyzeCrate,
  fetchAndAnalyzeSingleTrack,
} from './lib/spotifyApi'
import {
  clearSpotifySession,
  consumePendingSetState,
  getValidAccessToken,
  handleOAuthCallbackIfPresent,
  hasPlaylistWriteScope,
  savePendingSetState,
  startSpotifyLogin,
} from './lib/spotifyAuth'
import { buildDemoCrate, resolveDemoAnchorTrack } from './mocks/demoData'
import type {
  AnalysisProgress,
  AnalyzedCrate,
  AnalyzedTrack,
  BuildMode,
  CamelotCode,
  CreatedPlaylistResult,
  FeatureSourceSummary,
  NarrationLogEntry,
  SequenceStageId,
  SequencerResult,
  SequencingProgress,
  SourceMode,
} from './types/spotify'

type AppScreen =
  | 'login'
  | 'source_dialog'
  | 'analyzing'
  | 'sequencing'
  | 'builder'
  | 'summary'
  | 'result'
  | 'mashup'

const INITIAL_ANALYSIS_PROGRESS: AnalysisProgress = {
  stage: 'sources',
  stageLabel: 'Loading Your Selected Crate',
  detail: 'Preparing track-by-track analysis…',
  tracksFetched: 0,
  tracksTotal: 0,
  tracksAnalyzed: 0,
  spotifyMatchedCount: 0,
  reccoMatchedCount: 0,
  estimatedCount: 0,
  recentLogs: [],
  percent: 4,
}

const INITIAL_SEQUENCING_PROGRESS: SequencingProgress = {
  stage: 'sources',
  stageLabel: 'Loading Your Selected Playlist',
  detail: 'Preparing song key & BPM analysis…',
  tracksFetched: 0,
  tracksTotal: 0,
  tracksAnalyzed: 0,
  branchesExplored: 0,
  currentCohesion: 0,
  narrationLogs: [],
  percent: 4,
}

function getInitialBuildMode(): BuildMode {
  if (typeof window === 'undefined') return 'auto'
  const mode = new URLSearchParams(window.location.search).get('mode')
  if (mode === 'manual') return 'manual'
  if (mode === 'song') return 'song'
  return 'auto'
}

function getExplicitUrlBuildMode(): BuildMode | null {
  if (typeof window === 'undefined') return null
  const mode = new URLSearchParams(window.location.search).get('mode')
  if (mode === 'manual' || mode === 'song' || mode === 'auto') return mode
  return null
}

function isSpotifyAuthOrAllowlistError(message: string): boolean {
  return (
    message.includes('(401)') ||
    (message.includes('(403)') && !/insufficient client scope/i.test(message)) ||
    /not registered/i.test(message)
  )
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
  const [isDemo, setIsDemo] = useState<boolean>(false)
  const [buildMode, setBuildMode] = useState<BuildMode>(getInitialBuildMode)
  const [sourceMode, setSourceMode] = useState<SourceMode>('liked')
  const [playlistUrl, setPlaylistUrl] = useState<string>('')
  const [anchorTrackUrl, setAnchorTrackUrl] = useState<string>('')
  const [maxTracks, setMaxTracks] = useState<number | null>(null)
  const [preferredOpenerId, setPreferredOpenerId] = useState<string | null>(
    null,
  )
  const [crate, setCrate] = useState<AnalyzedCrate | null>(null)
  const [setTracks, setSetTracks] = useState<AnalyzedTrack[]>([])
  const [mashupTrackA, setMashupTrackA] = useState<AnalyzedTrack | null>(null)
  const [mashupTrackB, setMashupTrackB] = useState<AnalyzedTrack | null>(null)
  const [sequencerResult, setSequencerResult] =
    useState<SequencerResult | null>(null)
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress>(
    INITIAL_ANALYSIS_PROGRESS,
  )
  const [sequencingProgress, setSequencingProgress] =
    useState<SequencingProgress>(INITIAL_SEQUENCING_PROGRESS)
  const [error, setError] = useState<string | null>(null)
  const [needsWriteReauth, setNeedsWriteReauth] = useState<boolean>(false)

  const activeTimerRef = useRef<number | null>(null)
  const runIdRef = useRef<number>(0)

  const clearActiveTimer = () => {
    if (activeTimerRef.current !== null) {
      window.clearInterval(activeTimerRef.current)
      activeTimerRef.current = null
    }
  }

  const restoreCrateToWorkspace = (
    analyzedCrate: AnalyzedCrate,
    chosenBuildMode: BuildMode,
    chosenPlaylistUrl: string,
    chosenMaxTracks: number | null,
  ) => {
    setCrate(analyzedCrate)
    setIsDemo(false)
    setSourceMode(analyzedCrate.sourceMode)
    setPlaylistUrl(chosenPlaylistUrl)
    setBuildMode(chosenBuildMode)
    setMaxTracks(chosenMaxTracks)
    setPreferredOpenerId(null)
    setSetTracks([])
    setMashupTrackA(null)
    setMashupTrackB(null)
    setNeedsWriteReauth(!hasPlaylistWriteScope())

    if (chosenBuildMode === 'auto') {
      const seqResult = sequencePlaylist(analyzedCrate.tracks, {
        maxTracks: chosenMaxTracks,
      })
      setSequencerResult(seqResult)
      setScreen('result')
      return
    }

    setSequencerResult(null)
    setScreen(chosenBuildMode === 'song' ? 'mashup' : 'builder')
  }

  useEffect(() => {
    let cancelled = false

    async function initAuth() {
      const url = new URL(window.location.href)
      const hasOAuthParams =
        url.searchParams.has('code') || url.searchParams.has('error')

      if (!hasOAuthParams && hasDemoQueryParam()) {
        setIsDemo(true)
        setScreen('source_dialog')
        return
      }

      if (!hasOAuthParams) {
        const cached = await getActiveCachedCrate().catch(() => null)
        if (cached && !cancelled) {
          const explicitMode = getExplicitUrlBuildMode()
          const effectiveMode = explicitMode ?? cached.buildMode
          if (explicitMode && explicitMode !== cached.buildMode) {
            void updateActiveCacheMeta({ buildMode: explicitMode })
          }
          restoreCrateToWorkspace(
            cached.crate,
            effectiveMode,
            cached.playlistUrl,
            cached.maxTracks,
          )
          return
        }
      }
      try {
        const token = await handleOAuthCallbackIfPresent()
        if (cancelled) return

        const pending = consumePendingSetState()
        if (token && pending) {
          const trackById = new Map(
            pending.crate.tracks.map((t) => [t.id, t]),
          )
          const restoredBuildMode: BuildMode = pending.buildMode ?? 'manual'
          const restoredSet = (pending.setTrackIds ?? [])
            .map((id) => trackById.get(id))
            .filter((t): t is AnalyzedTrack => Boolean(t))

          setCrate(pending.crate)
          setBuildMode(restoredBuildMode)
          setSetTracks(restoredSet)
          setMaxTracks(pending.maxTracks ?? null)
          setPreferredOpenerId(pending.preferredOpenerId ?? null)
          setIsDemo(pending.crate.isDemo)
          setSourceMode(pending.crate.sourceMode)
          setNeedsWriteReauth(!hasPlaylistWriteScope())

          if (restoredBuildMode === 'auto') {
            const restoredOrdered = (pending.orderedTrackIds ?? [])
              .map((id) => trackById.get(id))
              .filter((t): t is AnalyzedTrack => Boolean(t))

            const fallbackResult = sequencePlaylist(pending.crate.tracks, {
              maxTracks: pending.maxTracks ?? null,
              preferredOpenerId: pending.preferredOpenerId ?? null,
            })

            const evaluated =
              restoredOrdered.length > 0
                ? evaluateTrackSequence(restoredOrdered, pending.crate.tracks)
                : fallbackResult

            setSequencerResult({
              ...evaluated,
              baselineCohesion: fallbackResult.baselineCohesion,
              branchesExplored: fallbackResult.branchesExplored,
              backtracksCount: fallbackResult.backtracksCount,
              iterativeImprovements: fallbackResult.iterativeImprovements,
              narrationLogs:
                pending.narrationLogs?.length > 0
                  ? pending.narrationLogs
                  : fallbackResult.narrationLogs,
            })
            setScreen('result')
            return
          }

          setScreen(
            pending.returnToSummary && restoredSet.length > 0
              ? 'summary'
              : 'builder',
          )
          return
        }

        if (token) {
          setIsDemo(false)
          setNeedsWriteReauth(!hasPlaylistWriteScope())
          setScreen('source_dialog')
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err)
          if (isSpotifyAuthOrAllowlistError(msg)) {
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
      clearActiveTimer()
    }
  }, [])

  const handleLoginClick = async (forceDialog = false) => {
    try {
      setError(null)
      if (forceDialog === true) {
        await clearCachedCrates()
        await clearCachedLikedSongs()
      }
      await startSpotifyLogin({ forceDialog: forceDialog === true })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleStartDemo = () => {
    clearActiveTimer()
    runIdRef.current += 1
    setError(null)
    setIsDemo(true)
    setSourceMode('liked')
    setPlaylistUrl('')
    setAnchorTrackUrl('')
    setMaxTracks(null)
    setPreferredOpenerId(null)
    setCrate(null)
    setSetTracks([])
    setMashupTrackA(null)
    setMashupTrackB(null)
    setSequencerResult(null)
    setNeedsWriteReauth(false)
    setScreen('source_dialog')
  }

  const runManualDemoAnalysis = (
    chosenMode: SourceMode,
    chosenUrl: string,
    skipAnimation = false,
    targetScreen: 'builder' | 'mashup' = 'builder',
    resolvedAnchor: AnalyzedTrack | null = null,
  ) => {
    clearActiveTimer()
    const runId = runIdRef.current + 1
    runIdRef.current = runId
    const demoCrate = buildDemoCrate(chosenMode, chosenUrl)

    if (skipAnimation) {
      setCrate(demoCrate)
      setSetTracks([])
      setSequencerResult(null)
      if (targetScreen === 'mashup') {
        setMashupTrackA(resolvedAnchor)
        setMashupTrackB(null)
      }
      setScreen(targetScreen)
      return
    }

    const total = demoCrate.tracks.length
    const t0 = demoCrate.tracks[0]
    const t1 = demoCrate.tracks[Math.min(1, total - 1)]
    const t2 = demoCrate.tracks[Math.min(2, total - 1)]
    const tLast = demoCrate.tracks[total - 1]

    const steps: AnalysisProgress[] = [
      {
        stage: 'sources',
        stageLabel: 'Importing Demo Crate',
        detail:
          chosenMode === 'liked'
            ? `Loaded ${total} Liked Songs from SpotKit Demo DJ…`
            : chosenMode === 'playlist'
              ? `Loaded ${total} tracks from "${demoCrate.playlistMeta?.name ?? 'Public Playlist'}"…`
              : `Merged ${total} unique tracks across Liked Songs & "${demoCrate.playlistMeta?.name ?? 'Playlist'}"…`,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: 0,
        spotifyMatchedCount: 0,
        reccoMatchedCount: 0,
        estimatedCount: 0,
        recentLogs: [
          demoCrate.playlistMeta
            ? `Playlist connected: ${demoCrate.playlistMeta.name} (${demoCrate.playlistCount} tracks)`
            : 'Loaded Liked Songs crate',
        ],
        percent: 18,
      },
      {
        stage: 'audio_features',
        stageLabel: 'Track-by-Track Spotify Audio Scan',
        detail: `Inspecting tempo, key signature & energy across ${total} tracks…`,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: Math.round(total * 0.35),
        spotifyMatchedCount: 0,
        reccoMatchedCount: 0,
        estimatedCount: 0,
        recentLogs: [
          `Analyzed: "${t1.name}" → ${t1.camelot} (${t1.musicalKey}) • ${t1.bpm} BPM`,
          `Analyzed: "${t0.name}" → ${t0.camelot} (${t0.musicalKey}) • ${t0.bpm} BPM`,
        ],
        percent: 44,
      },
      {
        stage: 'fallback_lookup',
        stageLabel: 'Harmonic & Tempo Verification',
        detail: `Cross-referencing BPM & key metadata for ${total} mock tracks…`,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: Math.round(total * 0.72),
        spotifyMatchedCount: 0,
        reccoMatchedCount: 0,
        estimatedCount: 0,
        recentLogs: [
          `Analyzed: "${t2.name}" → ${t2.camelot} (${t2.musicalKey}) • ${t2.bpm} BPM`,
          `Analyzed: "${t1.name}" → ${t1.camelot} (${t1.musicalKey}) • ${t1.bpm} BPM`,
        ],
        percent: 70,
      },
      {
        stage: 'camelot_mapping',
        stageLabel: 'Mapping Song Keys Across Crate',
        detail: `Resolving harmonic neighbors & cohesion vectors for ${total} tracks…`,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: total,
        spotifyMatchedCount: 0,
        reccoMatchedCount: 0,
        estimatedCount: 0,
        recentLogs: [
          `Analyzed: "${tLast.name}" → ${tLast.camelot} (${tLast.musicalKey}) • ${tLast.bpm} BPM`,
          `Analyzed: "${t2.name}" → ${t2.camelot} (${t2.musicalKey}) • ${t2.bpm} BPM`,
        ],
        percent: 90,
      },
      {
        stage: 'ready',
        stageLabel: 'Track-by-Track Analysis Complete',
        detail: `Ready! Pick your opening track to begin building your set.`,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: total,
        spotifyMatchedCount: 0,
        reccoMatchedCount: 0,
        estimatedCount: 0,
        recentLogs: [
          `Crate ready: ${total} tracks mapped by song key`,
          `Analyzed: "${tLast.name}" → ${tLast.camelot} (${tLast.musicalKey}) • ${tLast.bpm} BPM`,
        ],
        percent: 100,
      },
    ]

    setAnalysisProgress(steps[0])
    setScreen('analyzing')

    let stepIdx = 0
    activeTimerRef.current = window.setInterval(() => {
      if (runIdRef.current !== runId) {
        clearActiveTimer()
        return
      }
      stepIdx += 1
      if (stepIdx < steps.length) {
        setAnalysisProgress(steps[stepIdx])
      } else {
        clearActiveTimer()
        setCrate(demoCrate)
        setSetTracks([])
        setSequencerResult(null)
        if (targetScreen === 'mashup') {
          setMashupTrackA(resolvedAnchor)
          setMashupTrackB(null)
        }
        setScreen(targetScreen)
      }
    }, 360)
  }

  const playNarratedSequencing = (options: {
    analyzedCrate: AnalyzedCrate
    seqResult: SequencerResult
    chosenMaxTracks: number | null
    chosenOpenerId: string | null
    includeImportStages: boolean
    runId: number
  }) => {
    clearActiveTimer()
    const {
      analyzedCrate,
      seqResult,
      chosenMaxTracks,
      chosenOpenerId,
      includeImportStages,
      runId,
    } = options
    const total = analyzedCrate.tracks.length
    const t0 = analyzedCrate.tracks[0]
    const t1 = analyzedCrate.tracks[Math.min(1, total - 1)]
    const tLast = analyzedCrate.tracks[total - 1]

    const frames: SequencingProgress[] = []

    if (includeImportStages) {
      frames.push({
        stage: 'sources',
        stageLabel: 'Importing Demo Crate',
        detail:
          analyzedCrate.sourceMode === 'liked'
            ? `Loaded ${total} Liked Songs from SpotKit Demo DJ…`
            : analyzedCrate.sourceMode === 'playlist'
              ? `Loaded ${total} tracks from "${analyzedCrate.playlistMeta?.name ?? 'Public Playlist'}"…`
              : `Merged ${total} unique tracks across Liked Songs & "${analyzedCrate.playlistMeta?.name ?? 'Playlist'}"…`,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: 0,
        branchesExplored: 0,
        currentCohesion: 0,
        narrationLogs: [],
        percent: 14,
      })

      frames.push({
        stage: 'audio_features',
        stageLabel: 'Scanning Audio Features & Tempo',
        detail: `Resolving BPM & key signatures across ${total} tracks…`,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: Math.round(total * 0.45),
        branchesExplored: 0,
        currentCohesion: 0,
        narrationLogs: t0
          ? [
              {
                id: 'pre_1',
                step: 0,
                phase: 'scan',
                badge: 'AUDIO',
                message: `Scanned "${t0.name}" → ${t0.camelot} (${t0.musicalKey}) • ${t0.bpm} BPM`,
              },
              ...(t1 && t1.id !== t0.id
                ? [
                    {
                      id: 'pre_2',
                      step: 0,
                      phase: 'scan' as const,
                      badge: 'AUDIO',
                      message: `Scanned "${t1.name}" → ${t1.camelot} (${t1.musicalKey}) • ${t1.bpm} BPM`,
                    },
                  ]
                : []),
            ]
          : [],
        percent: 30,
      })

      frames.push({
        stage: 'camelot_mapping',
        stageLabel: 'Mapping Song Keys Across Playlist',
        detail: `All ${total} tracks mapped (${tLast ? `through "${tLast.name}"` : 'complete'}) — starting harmonic census…`,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: total,
        branchesExplored: 0,
        currentCohesion: 0,
        narrationLogs: seqResult.narrationLogs.slice(0, 1),
        percent: 46,
      })
    }

    const totalLogs = seqResult.narrationLogs.length
    const startIdx = includeImportStages ? 1 : 0

    for (let i = startIdx; i < totalLogs; i += 1) {
      const entry = seqResult.narrationLogs[i]
      const ratio = totalLogs > 1 ? (i + 1) / totalLogs : 1
      const stage: SequenceStageId =
        entry.phase === 'scan' || entry.phase === 'cluster'
          ? 'camelot_mapping'
          : entry.phase === 'recursive' || entry.phase === 'backtrack'
            ? 'recursive_search'
            : entry.phase === 'iterate'
              ? 'iterative_refine'
              : 'ready'

      const stageLabel =
        stage === 'camelot_mapping'
          ? 'Full-Crate Song Key & BPM Census'
          : stage === 'recursive_search'
            ? 'Recursive Lookahead & Backtracking'
            : stage === 'iterative_refine'
              ? 'Iterative 2-Opt & Transition Polish'
              : 'Optimal DJ Sequence Locked'

      const basePct = includeImportStages ? 50 : 82
      const pct = Math.min(
        100,
        Math.round(basePct + ratio * (100 - basePct)),
      )

      const estBranches =
        stage === 'camelot_mapping'
          ? 0
          : Math.round(seqResult.branchesExplored * Math.min(1, ratio * 1.1))

      const liveCohesion =
        stage === 'ready'
          ? seqResult.avgCohesion
          : stage === 'iterative_refine'
            ? seqResult.avgCohesion
            : seqResult.baselineCohesion > 0
              ? Math.min(
                  seqResult.avgCohesion,
                  Math.round(
                    seqResult.baselineCohesion +
                      (seqResult.avgCohesion - seqResult.baselineCohesion) *
                        ratio,
                  ),
                )
              : seqResult.avgCohesion

      frames.push({
        stage,
        stageLabel,
        detail: entry.message,
        tracksFetched: total,
        tracksTotal: total,
        tracksAnalyzed: total,
        branchesExplored: estBranches,
        currentCohesion: liveCohesion,
        narrationLogs: seqResult.narrationLogs.slice(0, i + 1),
        percent: pct,
      })
    }

    if (frames.length === 0) {
      setCrate(analyzedCrate)
      setSequencerResult(seqResult)
      setMaxTracks(chosenMaxTracks)
      setPreferredOpenerId(chosenOpenerId)
      setScreen('result')
      return
    }

    setSequencingProgress(frames[0])
    setScreen('sequencing')

    let frameIdx = 0
    const intervalMs = frames.length > 16 ? 260 : 340

    activeTimerRef.current = window.setInterval(() => {
      if (runIdRef.current !== runId) {
        clearActiveTimer()
        return
      }
      frameIdx += 1
      if (frameIdx < frames.length) {
        setSequencingProgress(frames[frameIdx])
      } else {
        clearActiveTimer()
        setCrate(analyzedCrate)
        setSequencerResult(seqResult)
        setMaxTracks(chosenMaxTracks)
        setPreferredOpenerId(chosenOpenerId)
        setScreen('result')
      }
    }, intervalMs)
  }

  const handleContinueFromSourceDialog = async (
    chosenMode: SourceMode,
    chosenUrl: string,
    chosenBuildMode: BuildMode,
    chosenMaxTracks: number | null,
    chosenAnchorTrackUrl: string,
    skipAnimation = false,
    forceRefresh = false,
  ) => {
    clearActiveTimer()
    setError(null)
    setSourceMode(chosenMode)
    setPlaylistUrl(chosenUrl)
    setBuildMode(chosenBuildMode)
    setMaxTracks(chosenMaxTracks)
    setAnchorTrackUrl(chosenAnchorTrackUrl)
    setPreferredOpenerId(null)
    setSetTracks([])
    setMashupTrackA(null)
    setMashupTrackB(null)
    setSequencerResult(null)

    const runId = runIdRef.current + 1
    runIdRef.current = runId

    if (isDemo) {
      if (chosenBuildMode === 'manual') {
        runManualDemoAnalysis(chosenMode, chosenUrl, skipAnimation, 'builder')
        return
      }
      if (chosenBuildMode === 'song') {
        const previewCrate = buildDemoCrate(chosenMode, chosenUrl)
        const resolvedAnchor = chosenAnchorTrackUrl.trim()
          ? resolveDemoAnchorTrack(chosenAnchorTrackUrl, previewCrate.tracks)
          : null
        runManualDemoAnalysis(
          chosenMode,
          chosenUrl,
          skipAnimation,
          'mashup',
          resolvedAnchor,
        )
        return
      }

      const demoCrate = buildDemoCrate(chosenMode, chosenUrl)
      const seqResult = sequencePlaylist(demoCrate.tracks, {
        maxTracks: chosenMaxTracks,
      })

      if (skipAnimation) {
        setCrate(demoCrate)
        setSequencerResult(seqResult)
        setScreen('result')
        return
      }

      playNarratedSequencing({
        analyzedCrate: demoCrate,
        seqResult,
        chosenMaxTracks,
        chosenOpenerId: null,
        includeImportStages: true,
        runId,
      })
      return
    }

    const token = await getValidAccessToken()
    if (!token) {
      clearSpotifySession()
      setError('Your Spotify session expired. Please reconnect.')
      setScreen('login')
      return
    }

    setNeedsWriteReauth(!hasPlaylistWriteScope())

    if (!forceRefresh) {
      const cachedCrate = await getCachedAnalyzedCrate(
        chosenMode,
        chosenUrl,
      ).catch(() => null)
      if (cachedCrate && runIdRef.current === runId) {
        let resolvedAnchor: AnalyzedTrack | null = null
        if (chosenBuildMode === 'song' && chosenAnchorTrackUrl.trim()) {
          const parsedTrackId = parseTrackId(chosenAnchorTrackUrl)
          const existing = parsedTrackId
            ? cachedCrate.tracks.find((t) => t.id === parsedTrackId)
            : undefined
          resolvedAnchor =
            existing ??
            (await fetchAndAnalyzeSingleTrack(token, chosenAnchorTrackUrl))
          if (runIdRef.current !== runId) return
        }
        void setCachedAnalyzedCrate(cachedCrate, {
          buildMode: chosenBuildMode,
          playlistUrl: chosenUrl,
          maxTracks: chosenMaxTracks,
        })
        restoreCrateToWorkspace(
          cachedCrate,
          chosenBuildMode,
          chosenUrl,
          chosenMaxTracks,
        )
        if (resolvedAnchor) {
          setMashupTrackA(resolvedAnchor)
        }
        return
      }
    }

    if (chosenBuildMode === 'manual' || chosenBuildMode === 'song') {
      setAnalysisProgress(INITIAL_ANALYSIS_PROGRESS)
      setScreen('analyzing')

      try {
        const analyzedCrate = await fetchAndAnalyzeCrate({
          accessToken: token,
          sourceMode: chosenMode,
          playlistUrl: chosenUrl,
          skipFeatureCache: forceRefresh,
          skipLikedSongsCache: forceRefresh,
          onProgress: (p) => {
            if (runIdRef.current === runId) {
              setAnalysisProgress(p)
            }
          },
        })

        if (runIdRef.current !== runId) return
        const prevActive = await getActiveCachedCrate().catch(() => null)
        if (prevActive && prevActive.crate.user.id !== analyzedCrate.user.id) {
          await clearCachedCrates()
          await clearCachedLikedSongs(prevActive.crate.user.id)
        }
        if (chosenBuildMode === 'song' && chosenAnchorTrackUrl.trim()) {
          const parsedTrackId = parseTrackId(chosenAnchorTrackUrl)
          const existing = parsedTrackId
            ? analyzedCrate.tracks.find((t) => t.id === parsedTrackId)
            : undefined
          const anchorTrack =
            existing ??
            (await fetchAndAnalyzeSingleTrack(token, chosenAnchorTrackUrl))
          if (runIdRef.current !== runId) return
          setMashupTrackA(anchorTrack)
        }
        void setCachedAnalyzedCrate(analyzedCrate, {
          buildMode: chosenBuildMode,
          playlistUrl: chosenUrl,
          maxTracks: chosenMaxTracks,
        })
        setCrate(analyzedCrate)
        setScreen(chosenBuildMode === 'song' ? 'mashup' : 'builder')
      } catch (err) {
        if (runIdRef.current !== runId) return
        const msg = err instanceof Error ? err.message : String(err)
        if (isSpotifyAuthOrAllowlistError(msg)) {
          clearSpotifySession()
          setError(msg)
          setScreen('login')
        } else {
          setError(msg)
          setScreen('source_dialog')
        }
      }
      return
    }

    setSequencingProgress(INITIAL_SEQUENCING_PROGRESS)
    setScreen('sequencing')

    try {
      const analyzedCrate = await fetchAndAnalyzeCrate({
        accessToken: token,
        sourceMode: chosenMode,
        playlistUrl: chosenUrl,
        skipFeatureCache: forceRefresh,
        skipLikedSongsCache: forceRefresh,
        onProgress: (p) => {
          if (runIdRef.current !== runId) return
          const mappedStage: SequenceStageId =
            p.stage === 'sources'
              ? 'sources'
              : p.stage === 'audio_features' || p.stage === 'fallback_lookup'
                ? 'audio_features'
                : 'camelot_mapping'

          const scanLogs: NarrationLogEntry[] = [...p.recentLogs]
            .reverse()
            .map((msg, i) => ({
              id: `fetch_log_${i}`,
              step: i + 1,
              phase: 'scan',
              badge: 'SCAN',
              message: msg,
            }))

          setSequencingProgress({
            stage: mappedStage,
            stageLabel: p.stageLabel,
            detail: p.detail,
            tracksFetched: p.tracksFetched,
            tracksTotal: p.tracksTotal,
            tracksAnalyzed: p.tracksAnalyzed,
            branchesExplored: 0,
            currentCohesion: 0,
            narrationLogs: scanLogs,
            percent: p.percent,
          })
        },
      })

      if (runIdRef.current !== runId) return

      const prevActive = await getActiveCachedCrate().catch(() => null)
      if (prevActive && prevActive.crate.user.id !== analyzedCrate.user.id) {
        await clearCachedCrates()
        await clearCachedLikedSongs(prevActive.crate.user.id)
      }
      void setCachedAnalyzedCrate(analyzedCrate, {
        buildMode: chosenBuildMode,
        playlistUrl: chosenUrl,
        maxTracks: chosenMaxTracks,
      })

      const seqResult = sequencePlaylist(analyzedCrate.tracks, {
        maxTracks: chosenMaxTracks,
      })

      if (skipAnimation) {
        setCrate(analyzedCrate)
        setSequencerResult(seqResult)
        setScreen('result')
        return
      }

      playNarratedSequencing({
        analyzedCrate,
        seqResult,
        chosenMaxTracks,
        chosenOpenerId: null,
        includeImportStages: false,
        runId,
      })
    } catch (err) {
      if (runIdRef.current !== runId) return
      const msg = err instanceof Error ? err.message : String(err)
      if (isSpotifyAuthOrAllowlistError(msg)) {
        clearSpotifySession()
        setError(msg)
        setScreen('login')
      } else {
        setError(msg)
        setScreen('source_dialog')
      }
    }
  }

  const handleCancelProgress = () => {
    runIdRef.current += 1
    clearActiveTimer()
    setScreen('source_dialog')
  }

  const handleSwitchBuildMode = (nextMode: BuildMode) => {
    clearActiveTimer()
    if (crate && !crate.isDemo) {
      void updateActiveCacheMeta({ buildMode: nextMode })
    }
    if (nextMode === 'manual') {
      setBuildMode('manual')
      if (crate) {
        setScreen('builder')
      }
      return
    }

    if (nextMode === 'song') {
      setBuildMode('song')
      if (crate) {
        setScreen('mashup')
      }
      return
    }

    setBuildMode('auto')
    if (!crate) return

    if (sequencerResult) {
      setScreen('result')
      return
    }

    const openerHint = preferredOpenerId ?? setTracks[0]?.id ?? null
    const nextResult = sequencePlaylist(crate.tracks, {
      maxTracks,
      preferredOpenerId: openerHint,
    })
    setPreferredOpenerId(openerHint)
    setSequencerResult(nextResult)
    setScreen('result')
  }

  const handleLoadExternalAnchorTrack = async (rawUrl: string) => {
    if (!crate) return
    if (isDemo || crate.isDemo) {
      const resolved = resolveDemoAnchorTrack(rawUrl, crate.tracks)
      if (!resolved) {
        throw new Error(
          'Could not detect a Spotify Track URL or Demo Track preset.',
        )
      }
      setMashupTrackA(resolved)
      setMashupTrackB(null)
      return
    }

    const parsedId = parseTrackId(rawUrl)
    if (!parsedId) {
      throw new Error(
        'Please paste a valid Spotify Track URL (e.g. https://open.spotify.com/track/...).',
      )
    }

    const existing = crate.tracks.find((t) => t.id === parsedId)
    if (existing) {
      setMashupTrackA(existing)
      setMashupTrackB(null)
      return
    }

    const token = await getValidAccessToken()
    if (!token) {
      throw new Error(
        'Your Spotify session expired. Please reconnect to load external tracks.',
      )
    }

    const loaded = await fetchAndAnalyzeSingleTrack(token, rawUrl)
    setMashupTrackA(loaded)
    setMashupTrackB(null)
  }

  const handleSelectTrack = (track: AnalyzedTrack) => {
    setSetTracks((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev
      return [...prev, track]
    })
  }

  const handleAutoPickDemoSet = () => {
    if (!crate || crate.tracks.length === 0) return
    const opener =
      crate.tracks.find((t) => t.id === 'demo_t01') ?? crate.tracks[0]
    const chosen: AnalyzedTrack[] = [opener]
    const chosenIds = new Set<string>([opener.id])

    while (chosen.length < Math.min(4, crate.tracks.length)) {
      const anchor = chosen[chosen.length - 1]
      const remaining = crate.tracks.filter((t) => !chosenIds.has(t.id))
      const ranked = rankRemainingTracksByCohesion(anchor, remaining)
      if (ranked.length === 0) break
      const next = ranked[0].track
      chosen.push(next)
      chosenIds.add(next.id)
    }

    setSetTracks(chosen)
  }

  const handleReplayDemoAnalysis = () => {
    if (!crate?.isDemo) return
    setSetTracks([])
    runManualDemoAnalysis(sourceMode, playlistUrl, false)
  }

  const handleSwitchDemoSource = (
    nextMode: SourceMode,
    nextPlaylistUrl: string,
    replayAnimation: boolean,
  ) => {
    clearActiveTimer()
    const runId = runIdRef.current + 1
    runIdRef.current = runId
    setError(null)
    setIsDemo(true)
    setSourceMode(nextMode)
    setPlaylistUrl(nextPlaylistUrl)
    setPreferredOpenerId(null)
    setSetTracks([])
    setMashupTrackA(null)
    setMashupTrackB(null)
    setSequencerResult(null)

    if (buildMode === 'manual') {
      runManualDemoAnalysis(nextMode, nextPlaylistUrl, !replayAnimation, 'builder')
      return
    }

    if (buildMode === 'song') {
      runManualDemoAnalysis(nextMode, nextPlaylistUrl, !replayAnimation, 'mashup')
      return
    }

    const demoCrate = buildDemoCrate(nextMode, nextPlaylistUrl)
    const seqResult = sequencePlaylist(demoCrate.tracks, {
      maxTracks,
    })

    if (!replayAnimation) {
      setCrate(demoCrate)
      setSequencerResult(seqResult)
      setScreen('result')
      return
    }

    playNarratedSequencing({
      analyzedCrate: demoCrate,
      seqResult,
      chosenMaxTracks: maxTracks,
      chosenOpenerId: null,
      includeImportStages: true,
      runId,
    })
  }

  const handleRevertLast = () => {
    setSetTracks((prev) => prev.slice(0, -1))
  }

  const handleRevertToIndex = (index: number) => {
    setSetTracks((prev) => prev.slice(0, index + 1))
  }

  const handleResetSet = () => {
    setSetTracks([])
  }

  const handleReplayNarration = () => {
    if (!crate) return
    const runId = runIdRef.current + 1
    runIdRef.current = runId
    const freshResult = sequencePlaylist(crate.tracks, {
      maxTracks,
      preferredOpenerId,
    })
    playNarratedSequencing({
      analyzedCrate: crate,
      seqResult: freshResult,
      chosenMaxTracks: maxTracks,
      chosenOpenerId: preferredOpenerId,
      includeImportStages: crate.isDemo,
      runId,
    })
  }

  const handleRerunSequencer = (
    nextMaxTracks: number | null,
    nextPreferredOpenerId: string | null,
  ) => {
    if (!crate) return
    setMaxTracks(nextMaxTracks)
    setPreferredOpenerId(nextPreferredOpenerId)
    if (!crate.isDemo) {
      void updateActiveCacheMeta({ maxTracks: nextMaxTracks })
    }
    const nextResult = sequencePlaylist(crate.tracks, {
      maxTracks: nextMaxTracks,
      preferredOpenerId: nextPreferredOpenerId,
    })
    setSequencerResult(nextResult)
  }

  const handleMoveTrack = (fromIndex: number, toIndex: number) => {
    if (!crate || !sequencerResult) return
    const list = [...sequencerResult.orderedTracks]
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= list.length ||
      toIndex >= list.length ||
      fromIndex === toIndex
    ) {
      return
    }
    const [moved] = list.splice(fromIndex, 1)
    list.splice(toIndex, 0, moved)
    const evaluated = evaluateTrackSequence(list, crate.tracks)
    setSequencerResult({
      ...sequencerResult,
      ...evaluated,
    })
  }

  const handleRemoveTrack = (trackId: string) => {
    if (!crate || !sequencerResult || sequencerResult.orderedTracks.length <= 1) {
      return
    }
    const nextOrdered = sequencerResult.orderedTracks.filter(
      (t) => t.id !== trackId,
    )
    const evaluated = evaluateTrackSequence(nextOrdered, crate.tracks)
    setSequencerResult({
      ...sequencerResult,
      ...evaluated,
    })
  }

  const handleInsertTrackAtBestSpot = (track: AnalyzedTrack) => {
    if (!crate || !sequencerResult) return
    if (sequencerResult.orderedTracks.some((t) => t.id === track.id)) return

    const bestSlot = findBestInsertionPosition(
      track,
      sequencerResult.orderedTracks,
    )
    const nextOrdered = [...sequencerResult.orderedTracks]
    nextOrdered.splice(bestSlot.index, 0, track)

    const evaluated = evaluateTrackSequence(nextOrdered, crate.tracks)
    const nextLog: NarrationLogEntry = {
      id: `manual_insert_${Date.now().toString(36)}`,
      step: sequencerResult.narrationLogs.length + 1,
      phase: 'iterate',
      badge: 'INSERT',
      message: `Inserted "${track.name}" (${track.camelot} • ${track.bpm} BPM) from crate pool at slot #${bestSlot.index + 1}.`,
      detail: `Selected optimal bridge position based on adjacent song key & BPM cohesion.`,
      scoreImpact: `${evaluated.avgCohesion}% avg`,
    }

    setSequencerResult({
      ...sequencerResult,
      ...evaluated,
      narrationLogs: [...sequencerResult.narrationLogs, nextLog],
    })
  }

  const handleUpdateTrackMeta = (
    trackId: string,
    updates: { bpm: number; camelot: CamelotCode },
  ) => {
    const camInfo = camelotToPitchAndMode(updates.camelot)
    const patchTrack = (t: AnalyzedTrack): AnalyzedTrack =>
      t.id === trackId
        ? {
            ...t,
            bpm: updates.bpm,
            camelot: updates.camelot,
            musicalKey: camInfo.musicalKey,
            pitchClass: camInfo.pitchClass,
            mode: camInfo.mode,
            featureSource: 'manual',
          }
        : t

    const nextCrateTracks = crate ? crate.tracks.map(patchTrack) : null
    if (crate && nextCrateTracks) {
      const nextSummary: FeatureSourceSummary = {
        spotify: 0,
        reccobeats: 0,
        estimated: 0,
        curated: 0,
        manual: 0,
      }
      for (const t of nextCrateTracks) {
        nextSummary[t.featureSource] += 1
      }
      const nextCrate: AnalyzedCrate = {
        ...crate,
        tracks: nextCrateTracks,
        featureSummary: nextSummary,
      }
      setCrate(nextCrate)
      if (!crate.isDemo) {
        void setCachedAnalyzedCrate(nextCrate, {
          buildMode,
          playlistUrl,
          maxTracks,
        })
        const updatedTrack = nextCrateTracks.find((t) => t.id === trackId)
        if (updatedTrack) {
          void setCachedTrackFeatures([
            {
              trackId: updatedTrack.id,
              feat: {
                id: updatedTrack.id,
                tempo: updatedTrack.bpm,
                key: updatedTrack.pitchClass,
                mode: updatedTrack.mode,
                energy: updatedTrack.energy,
                danceability: updatedTrack.danceability,
                valence: updatedTrack.valence,
              },
              source: 'manual',
            },
          ])
        }
      }
    }
    setSetTracks((prev) => prev.map(patchTrack))
    setMashupTrackA((prev) => (prev ? patchTrack(prev) : prev))
    setMashupTrackB((prev) => (prev ? patchTrack(prev) : prev))

    if (sequencerResult && nextCrateTracks) {
      const nextOrdered = sequencerResult.orderedTracks.map(patchTrack)
      const evaluated = evaluateTrackSequence(nextOrdered, nextCrateTracks)
      setSequencerResult({
        ...sequencerResult,
        ...evaluated,
      })
    }
  }

  const handleAuthorizeWriteScope = async () => {
    if (!crate) return
    savePendingSetState({
      crate,
      buildMode,
      setTrackIds: setTracks.map((t) => t.id),
      returnToSummary: screen === 'summary',
      maxTracks,
      preferredOpenerId,
      orderedTrackIds: sequencerResult
        ? sequencerResult.orderedTracks.map((t) => t.id)
        : [],
      narrationLogs: sequencerResult ? sequencerResult.narrationLogs : [],
    })
    await startSpotifyLogin({ forceDialog: true })
  }

  const handleCreatePlaylist = async (options: {
    name: string
    description: string
    isPublic: boolean
  }): Promise<CreatedPlaylistResult> => {
    const tracksToSave =
      screen === 'result'
        ? (sequencerResult?.orderedTracks ?? [])
        : setTracks

    if (isDemo || crate?.isDemo) {
      return {
        id: `demo_${Date.now().toString(36)}`,
        name: options.name.trim() || 'MakeASet Demo Mix',
        externalUrl: 'https://open.spotify.com/',
        trackCount: tracksToSave.length,
        isPublic: options.isPublic,
        isDemo: true,
      }
    }

    const token = await getValidAccessToken()
    if (!token) {
      throw new Error(
        'Spotify access token expired. Authorize Spotify again to create your playlist.',
      )
    }

    try {
      return await createSpotifyPlaylistFromSet({
        accessToken: token,
        name: options.name,
        description: options.description,
        isPublic: options.isPublic,
        tracks: tracksToSave,
      })
    } catch (err) {
      if (err instanceof InsufficientScopeError) {
        setNeedsWriteReauth(true)
        throw new Error(
          'Your current Spotify session is missing playlist creation permissions. Click "Authorize Spotify Playlist Creation →" above to grant permission without losing your set.',
        )
      }
      throw err
    }
  }

  const handleRefreshCrate = async () => {
    if (!crate || crate.isDemo) return
    await clearCachedCrates()
    await clearCachedLikedSongs()
    await handleContinueFromSourceDialog(
      sourceMode,
      playlistUrl,
      buildMode,
      maxTracks,
      anchorTrackUrl,
      false,
      true,
    )
  }

  const handleExitToLogin = async () => {
    runIdRef.current += 1
    clearActiveTimer()
    if (isDemo || crate?.isDemo) {
      // Leaving the demo should never sign a connected user out or wipe cached crate data.
      clearDemoQueryParam()
      const cached = await getActiveCachedCrate().catch(() => null)
      if (cached) {
        restoreCrateToWorkspace(
          cached.crate,
          cached.buildMode,
          cached.playlistUrl,
          cached.maxTracks,
        )
        return
      }
      setCrate(null)
      setSetTracks([])
      setMashupTrackA(null)
      setMashupTrackB(null)
      setSequencerResult(null)
      setIsDemo(false)
      setError(null)
      setSourceMode('liked')
      setPlaylistUrl('')
      setAnchorTrackUrl('')
      const token = await getValidAccessToken().catch(() => null)
      setNeedsWriteReauth(token ? !hasPlaylistWriteScope() : false)
      setScreen(token ? 'source_dialog' : 'login')
      return
    }
    clearSpotifySession()
    void clearCachedCrates()
    void clearCachedLikedSongs()
    setCrate(null)
    setSetTracks([])
    setMashupTrackA(null)
    setMashupTrackB(null)
    setSequencerResult(null)
    setIsDemo(false)
    setError(null)
    setScreen('login')
  }

  const showWorkspaceModeBar =
    crate !== null &&
    (screen === 'builder' ||
      screen === 'summary' ||
      screen === 'result' ||
      screen === 'mashup')

  return (
    <div className="appShell">
      <header className="appHeader">
        <div className="headerRow">
          <div className="headerBrandGroup">
            <div>
              <div className="brandTitle">
                <span className="brandAccent">SpotKit</span> / MakeASet
              </div>
              <div className="brandSubtitle">
                Automatic &amp; manual harmonic + BPM DJ set builder
              </div>
            </div>
          </div>
          <div
            className="brandBreakLogos"
            aria-label="Rohan Varshney Signature Mark"
          >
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
            {!isDemo && (
              <button
                type="button"
                className="button demoBtn small"
                onClick={handleStartDemo}
                title="Explore MakeASet offline with a mock crate — your Spotify session and cache are not touched"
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

        {screen === 'source_dialog' && (
          <SourceDialogView
            isDemo={isDemo}
            initialSourceMode={sourceMode}
            initialPlaylistUrl={playlistUrl}
            initialBuildMode={buildMode}
            initialMaxTracks={maxTracks}
            initialAnchorTrackUrl={anchorTrackUrl}
            error={error}
            onContinue={(
              mode,
              url,
              chosenBuildMode,
              chosenMax,
              chosenAnchorUrl,
              skipAnim,
            ) =>
              void handleContinueFromSourceDialog(
                mode,
                url,
                chosenBuildMode,
                chosenMax,
                chosenAnchorUrl,
                skipAnim,
              )
            }
            onSwitchAccount={() => void handleLoginClick(true)}
            onBackToHome={() => void handleExitToLogin()}
            onStartDemo={handleStartDemo}
          />
        )}

        {screen === 'analyzing' && (
          <AnalysisView
            progress={analysisProgress}
            onCancel={handleCancelProgress}
          />
        )}

        {screen === 'sequencing' && (
          <SequencingView
            progress={sequencingProgress}
            maxTracks={maxTracks}
            onCancel={handleCancelProgress}
          />
        )}

        {showWorkspaceModeBar && (
          <div className="card modeSwitcherBar">
            <div className="modeSwitcherLeft">
              <span className="modeSwitcherLabel">Set Mode</span>
              <ModeToggle
                mode={buildMode}
                onChange={handleSwitchBuildMode}
                variant="compact"
              />
            </div>
            <span className="mutedSmall">
              {buildMode === 'auto'
                ? 'Auto-sequenced from your analyzed crate • switch to Manual or Song anytime'
                : buildMode === 'song'
                  ? 'Mashup Finder • pick Song A + Song B to inspect & download a mashup PNG'
                  : 'Manual track-by-track mode • switch to Automatic or Song anytime without re-scanning'}
            </span>
          </div>
        )}

        {screen === 'builder' && crate && (
          <SetBuilderView
            crate={crate}
            setTracks={setTracks}
            currentPlaylistUrl={playlistUrl}
            onSelectTrack={handleSelectTrack}
            onRevertLast={handleRevertLast}
            onRevertToIndex={handleRevertToIndex}
            onResetSet={handleResetSet}
            onEndSet={() => setScreen('summary')}
            onChangeSources={() => setScreen('source_dialog')}
            onAutoPickDemoSet={
              crate.isDemo ? handleAutoPickDemoSet : undefined
            }
            onReplayAnalysis={
              crate.isDemo ? handleReplayDemoAnalysis : undefined
            }
            onSwitchDemoSource={
              crate.isDemo ? handleSwitchDemoSource : undefined
            }
            onConnectRealSpotify={
              crate.isDemo ? () => void handleLoginClick(false) : undefined
            }
            onRefreshCrate={
              !crate.isDemo ? () => void handleRefreshCrate() : undefined
            }
            onBackToLogin={() => void handleExitToLogin()}
            onUpdateTrackMeta={handleUpdateTrackMeta}
          />
        )}

        {screen === 'summary' && crate && (
          <FinalTracklistView
            crate={crate}
            setTracks={setTracks}
            onReEditFromLast={() => setScreen('builder')}
            onCreatePlaylist={handleCreatePlaylist}
            onAuthorizeWriteScope={() => void handleAuthorizeWriteScope()}
            onConnectRealSpotify={
              crate.isDemo ? () => void handleLoginClick(false) : undefined
            }
            needsWriteReauth={needsWriteReauth}
          />
        )}

        {screen === 'result' && crate && sequencerResult && (
          <PlaylistResultView
            crate={crate}
            result={sequencerResult}
            maxTracks={maxTracks}
            preferredOpenerId={preferredOpenerId}
            currentPlaylistUrl={playlistUrl}
            needsWriteReauth={needsWriteReauth}
            onRerunSequencer={handleRerunSequencer}
            onReplayNarration={handleReplayNarration}
            onSwitchDemoSource={
              crate.isDemo ? handleSwitchDemoSource : undefined
            }
            onMoveTrack={handleMoveTrack}
            onRemoveTrack={handleRemoveTrack}
            onInsertTrackAtBestSpot={handleInsertTrackAtBestSpot}
            onUpdateTrackMeta={handleUpdateTrackMeta}
            onCreatePlaylist={handleCreatePlaylist}
            onAuthorizeWriteScope={() => void handleAuthorizeWriteScope()}
            onConnectRealSpotify={
              crate.isDemo ? () => void handleLoginClick(false) : undefined
            }
            onRefreshCrate={
              !crate.isDemo ? () => void handleRefreshCrate() : undefined
            }
            onChangeSources={() => setScreen('source_dialog')}
            onBackToLogin={() => void handleExitToLogin()}
          />
        )}
        {screen === 'mashup' && crate && (
          <MashupFinderView
            crate={crate}
            trackA={mashupTrackA}
            trackB={mashupTrackB}
            brandLogoSrc={brandLogoUrl}
            signatureSrc={freehandSignatureUrl}
            currentPlaylistUrl={playlistUrl}
            onSelectTrackA={setMashupTrackA}
            onSelectTrackB={setMashupTrackB}
            onSwapTracks={() => {
              const prevA = mashupTrackA
              const prevB = mashupTrackB
              setMashupTrackA(prevB)
              setMashupTrackB(prevA)
            }}
            onLoadExternalAnchorTrack={handleLoadExternalAnchorTrack}
            onUpdateTrackMeta={handleUpdateTrackMeta}
            onSwitchDemoSource={
              crate.isDemo ? handleSwitchDemoSource : undefined
            }
            onConnectRealSpotify={
              crate.isDemo ? () => void handleLoginClick(false) : undefined
            }
            onRefreshCrate={
              !crate.isDemo ? () => void handleRefreshCrate() : undefined
            }
            onChangeSources={() => setScreen('source_dialog')}
            onBackToLogin={() => void handleExitToLogin()}
          />
        )}
      </main>

      <footer className="appFooter">
        © 2026 Rohan Varshney. All Rights Reserved. SpotKit MakeASet is an
        independent project and is not affiliated with, endorsed by, or
        sponsored by Spotify AB.
      </footer>
    </div>
  )
}

export default App
