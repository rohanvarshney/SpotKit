// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useMemo, useState } from 'react'
import { applyFallbackImageOnError } from '../../../shared/demoArtwork'
import {
  ALL_CAMELOT_CODES,
  camelotToPitchAndMode,
  formatDuration,
  getCompatibleCamelotKeys,
  getMixableBpmBounds,
  isDirectlyMixableCandidate,
  parsePlaylistId,
  rankRemainingTracksByCohesion,
} from '../lib/camelotEngine'
import { formatCrateSyncAge } from '../lib/crateCache'
import {
  analyzeMashupPair,
  formatMashupClipboardText,
} from '../lib/mashupEngine'
import { downloadMashupImage } from '../lib/mashupImageExporter'
import {
  DEMO_ANCHOR_TRACK_PRESETS,
  DEMO_LIKED_TRACK_COUNT,
  DEMO_PLAYLIST_PRESETS,
} from '../mocks/demoData'
import type {
  AnalyzedCrate,
  AnalyzedTrack,
  CamelotCode,
  CohesionTier,
  SourceMode,
} from '../types/spotify'
import { CamelotWheelSvg } from './CamelotWheelSvg'

interface MashupFinderViewProps {
  crate: AnalyzedCrate
  trackA: AnalyzedTrack | null
  trackB: AnalyzedTrack | null
  brandLogoSrc: string
  signatureSrc: string
  currentPlaylistUrl?: string
  onSelectTrackA: (track: AnalyzedTrack | null) => void
  onSelectTrackB: (track: AnalyzedTrack | null) => void
  onSwapTracks: () => void
  onLoadExternalAnchorTrack: (trackUrl: string) => Promise<void>
  onUpdateTrackMeta: (
    trackId: string,
    updates: { bpm: number; camelot: CamelotCode },
  ) => void
  onSwitchDemoSource?: (
    mode: SourceMode,
    playlistUrl: string,
    replayAnimation: boolean,
  ) => void
  onConnectRealSpotify?: () => void
  onRefreshCrate?: () => void
  onChangeSources: () => void
  onBackToLogin: () => void
}

const INITIAL_VISIBLE_COUNT = 150

type OpenerSort =
  | 'default'
  | 'bpm_asc'
  | 'bpm_desc'
  | 'camelot'
  | 'energy_desc'

type BpmFilter = 'all' | 'slow' | 'mid' | 'house' | 'fast'
type SourceFilter = 'all' | 'liked' | 'playlist'

function tierLabel(tier: CohesionTier): string {
  switch (tier) {
    case 'perfect':
      return 'Lock'
    case 'great':
      return 'Smooth'
    case 'good':
      return 'Compatible'
    case 'moderate':
      return 'Bridge'
    case 'clash':
      return 'Jump'
  }
}

function featureSourceTag(track: AnalyzedTrack): string {
  switch (track.featureSource) {
    case 'spotify':
      return 'Spotify Audio'
    case 'reccobeats':
      return 'Public Audio DB'
    case 'estimated':
      return 'Estimated'
    case 'curated':
      return 'Mock Crate'
    case 'manual':
      return 'Edited'
  }
}

export function MashupFinderView({
  crate,
  trackA,
  trackB,
  brandLogoSrc,
  signatureSrc,
  currentPlaylistUrl = '',
  onSelectTrackA,
  onSelectTrackB,
  onSwapTracks,
  onLoadExternalAnchorTrack,
  onUpdateTrackMeta,
  onSwitchDemoSource,
  onConnectRealSpotify,
  onRefreshCrate,
  onChangeSources,
  onBackToLogin,
}: MashupFinderViewProps) {
  const [externalUrlInput, setExternalUrlInput] = useState('')
  const [loadingExternal, setLoadingExternal] = useState(false)
  const [externalError, setExternalError] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [camelotFilter, setCamelotFilter] = useState<'all' | CamelotCode>('all')
  const [bpmFilter, setBpmFilter] = useState<BpmFilter>('all')
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [openerSort, setOpenerSort] = useState<OpenerSort>('default')

  const [editingTrackId, setEditingTrackId] = useState<string | null>(null)
  const [editBpm, setEditBpm] = useState<string>('')
  const [editCamelot, setEditCamelot] = useState<CamelotCode>('8A')

  const [isExportingImage, setIsExportingImage] = useState(false)
  const [exportStatus, setExportStatus] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [copiedNotes, setCopiedNotes] = useState(false)
  const [limitState, setLimitState] = useState<{ key: string; limit: number }>({
    key: '',
    limit: INITIAL_VISIBLE_COUNT,
  })

  const filterKey = `${trackA?.id ?? 'none'}|${searchQuery}|${camelotFilter}|${bpmFilter}|${sourceFilter}|${openerSort}`
  const visibleLimit =
    limitState.key === filterKey ? limitState.limit : INITIAL_VISIBLE_COUNT

  const analysis = useMemo(() => {
    if (!trackA || !trackB) return null
    return analyzeMashupPair(trackA, trackB)
  }, [trackA, trackB])

  const compatibleKeys = useMemo(
    () => (trackA ? getCompatibleCamelotKeys(trackA.camelot) : null),
    [trackA],
  )

  const anchorBpmBounds = useMemo(
    () => (trackA ? getMixableBpmBounds(trackA.bpm) : null),
    [trackA],
  )

  const mixablePartnerPool = useMemo(() => {
    if (!trackA) return []
    return crate.tracks.filter(
      (track) =>
        track.id !== trackA.id && isDirectlyMixableCandidate(trackA, track),
    )
  }, [crate.tracks, trackA])

  const filteredPool = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const basePool = trackA ? mixablePartnerPool : crate.tracks
    return basePool.filter((track) => {
      if (trackA && track.id === trackA.id) return false
      if (sourceFilter !== 'all' && !track.sources.includes(sourceFilter)) {
        return false
      }
      if (camelotFilter !== 'all' && track.camelot !== camelotFilter) {
        return false
      }
      if (bpmFilter === 'slow' && track.bpm >= 100) return false
      if (bpmFilter === 'mid' && (track.bpm < 100 || track.bpm > 119))
        return false
      if (bpmFilter === 'house' && (track.bpm < 120 || track.bpm > 132))
        return false
      if (bpmFilter === 'fast' && track.bpm <= 132) return false
      if (q) {
        const hay = `${track.name} ${track.artistNames} ${track.albumName} ${track.camelot} ${track.musicalKey}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [
    crate.tracks,
    mixablePartnerPool,
    trackA,
    searchQuery,
    camelotFilter,
    bpmFilter,
    sourceFilter,
  ])

  const sortedAnchorCandidates = useMemo(() => {
    const copy = [...filteredPool]
    switch (openerSort) {
      case 'bpm_asc':
        return copy.sort((a, b) => a.bpm - b.bpm)
      case 'bpm_desc':
        return copy.sort((a, b) => b.bpm - a.bpm)
      case 'camelot':
        return copy.sort((a, b) => a.camelot.localeCompare(b.camelot))
      case 'energy_desc':
        return copy.sort((a, b) => b.energy - a.energy)
      default:
        return copy
    }
  }, [filteredPool, openerSort])

  const rankedPartners = useMemo(() => {
    if (!trackA) return []
    return rankRemainingTracksByCohesion(trackA, filteredPool)
  }, [trackA, filteredPool])

  const activeDemoPresetId = parsePlaylistId(currentPlaylistUrl)
  const showEstimationNote =
    !crate.isDemo && crate.featureSummary.estimated > 0

  const handleLoadExternalSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!externalUrlInput.trim()) return
    setExternalError(null)
    setLoadingExternal(true)
    try {
      await onLoadExternalAnchorTrack(externalUrlInput)
      setExternalUrlInput('')
    } catch (err) {
      setExternalError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoadingExternal(false)
    }
  }

  const handlePickBestDemoMashup = () => {
    if (crate.tracks.length < 2) return
    const opener =
      crate.tracks.find((t) => t.id === 'demo_t01') ?? crate.tracks[0]
    const otherTracks = crate.tracks.filter((t) => t.id !== opener.id)
    const mixableOthers = otherTracks.filter((t) =>
      isDirectlyMixableCandidate(opener, t),
    )
    const ranked = rankRemainingTracksByCohesion(
      opener,
      mixableOthers.length > 0 ? mixableOthers : otherTracks,
    )
    onSelectTrackA(opener)
    if (ranked.length > 0) {
      onSelectTrackB(ranked[0].track)
    }
  }

  const handlePickTopPartner = () => {
    if (!trackA || mixablePartnerPool.length === 0) return
    const ranked = rankRemainingTracksByCohesion(trackA, mixablePartnerPool)
    if (ranked.length > 0) {
      onSelectTrackB(ranked[0].track)
    }
  }

  const handleDownloadVisual = async () => {
    if (!analysis) return
    setIsExportingImage(true)
    setExportError(null)
    setExportStatus(null)
    try {
      const res = await downloadMashupImage({
        analysis,
        brandLogoSrc,
        signatureSrc,
        isDemo: crate.isDemo,
      })
      setExportStatus(`✓ Downloaded ${res.filename}`)
      window.setTimeout(() => setExportStatus(null), 3500)
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'Could not generate mashup PNG image.',
      )
    } finally {
      setIsExportingImage(false)
    }
  }

  const handleCopyNotes = async () => {
    if (!analysis) return
    try {
      await navigator.clipboard.writeText(formatMashupClipboardText(analysis))
      setCopiedNotes(true)
      window.setTimeout(() => setCopiedNotes(false), 2200)
    } catch {
      // Ignore clipboard failure
    }
  }

  const openEditor = (track: AnalyzedTrack) => {
    setEditingTrackId(track.id)
    setEditBpm(String(track.bpm))
    setEditCamelot(track.camelot)
  }

  const saveEditor = (trackId: string, e: React.FormEvent) => {
    e.preventDefault()
    const parsedBpm = Number.parseInt(editBpm, 10)
    const validBpm = Number.isFinite(parsedBpm)
      ? Math.min(220, Math.max(45, parsedBpm))
      : 120
    onUpdateTrackMeta(trackId, { bpm: validBpm, camelot: editCamelot })
    setEditingTrackId(null)
  }

  const renderDeckCard = (
    track: AnalyzedTrack,
    deckLabel: string,
    deckClass: 'deckA' | 'deckB',
  ) => (
    <div className={`mashupDeckCard ${deckClass}`}>
      <div className="mashupDeckTop">
        <span className="mashupDeckBadge">{deckLabel}</span>
        <button
          type="button"
          className="inlineEditBtn"
          onClick={() =>
            editingTrackId === track.id
              ? setEditingTrackId(null)
              : openEditor(track)
          }
        >
          {editingTrackId === track.id ? 'Close' : 'Edit Key/BPM'}
        </button>
      </div>

      <div className="mashupDeckBody">
        {track.albumArtUrl ? (
          <img
            src={track.albumArtUrl}
            alt=""
            className="mashupDeckArt"
            onError={(e) =>
              applyFallbackImageOnError(
                e.currentTarget,
                track.fallbackAlbumArtUrl,
              )
            }
          />
        ) : (
          <div className="mashupDeckArt placeholderArt">♫</div>
        )}
        <div className="mashupDeckInfo">
          <div className="mashupDeckTitle" title={track.name}>
            {track.name}
          </div>
          <div className="mashupDeckArtist" title={track.artistNames}>
            {track.artistNames} • {track.albumName}
          </div>
          <div className="mashupDeckPills">
            <span className="camelotBadge">
              {track.camelot} ({track.musicalKey})
            </span>
            <span className="bpmBadge">{track.bpm} BPM</span>
            <span className="energyBadge">
              Energy {Math.round(track.energy * 100)}%
            </span>
            <span className="metaPill">{featureSourceTag(track)}</span>
          </div>
        </div>
      </div>

      {editingTrackId === track.id && (
        <form
          className="inlineEditForm"
          onSubmit={(e) => saveEditor(track.id, e)}
        >
          <label className="inlineEditField">
            <span>BPM</span>
            <input
              type="number"
              min={45}
              max={220}
              className="input smallInput"
              value={editBpm}
              onChange={(e) => setEditBpm(e.target.value)}
            />
          </label>
          <label className="inlineEditField">
            <span>Song Key</span>
            <select
              className="select smallSelect"
              value={editCamelot}
              onChange={(e) => setEditCamelot(e.target.value as CamelotCode)}
            >
              {ALL_CAMELOT_CODES.map((code) => (
                <option key={code} value={code}>
                  {code} ({camelotToPitchAndMode(code).musicalKey})
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="button spotifyBtn small">
            Save
          </button>
        </form>
      )}
    </div>
  )

  return (
    <div className="mashupWrap">
      {/* Toolbar */}
      <div className="card builderToolbarCard">
        <div className="builderTopRow">
          <div>
            <div className="badgeRow">
              <span className="heroBadge">
                {crate.isDemo ? 'DEMO MODE • MASHUP FINDER' : 'MASHUP FINDER'}
              </span>
              <span className="sessionUserName">
                {crate.user.display_name || crate.user.id}
              </span>
              <span className="metaPill">
                {crate.tracks.length.toLocaleString()} Crate Tracks
              </span>
              {crate.playlistMeta && (
                <span className="metaPill playlistMetaPill">
                  📋 {crate.playlistMeta.name}
                </span>
              )}
              {showEstimationNote && (
                <span
                  className="metaPill subtleWarnPill"
                  title="Audio metadata wasn't directly available from Spotify for some tracks, so MakeASet used a public music database and smart estimates. You can manually fine-tune any track's BPM or song key with Edit Key/BPM."
                >
                  ℹ {crate.featureSummary.estimated.toLocaleString()} estimated (editable)
                </span>
              )}
              {!crate.isDemo && crate.analyzedAt && (
                <span className="metaPill">
                  {formatCrateSyncAge(crate.analyzedAt)}
                </span>
              )}
            </div>
            <h2 className="builderHeading">
              {analysis
                ? `Mashup Match: ${analysis.trackA.name} × ${analysis.trackB.name}`
                : trackA
                  ? `Step 2: Pick Song B to Mash with "${trackA.name}"`
                  : 'Step 1: Choose Your Anchor Song (Song A)'}
            </h2>
          </div>

          <div className="builderActions">
            {crate.isDemo && onConnectRealSpotify && (
              <button
                type="button"
                className="button spotifyBtn small"
                onClick={onConnectRealSpotify}
              >
                Connect Real Spotify
              </button>
            )}
            {crate.isDemo && !analysis && (
              <button
                type="button"
                className="button demoBtn small"
                onClick={handlePickBestDemoMashup}
              >
                ⚡ Try Top Demo Mashup
              </button>
            )}
            {!crate.isDemo && onRefreshCrate && (
              <button
                type="button"
                className="button small"
                onClick={onRefreshCrate}
                title="Force a fresh scan of your tracks and audio features from Spotify"
              >
                ↻ Refresh Crate
              </button>
            )}
            <button
              type="button"
              className="button secondary small"
              onClick={onChangeSources}
            >
              Change Crate
            </button>
            <button
              type="button"
              className="button secondary small"
              onClick={onBackToLogin}
            >
              {crate.isDemo ? '← Exit Demo' : 'Disconnect'}
            </button>
          </div>
        </div>

        {crate.isDemo && onSwitchDemoSource && (
          <div className="demoSwitcherStrip">
            <span className="demoSwitcherLabel">
              Demo Crate Switcher (instant switch):
            </span>
            <div className="demoSwitcherPills">
              <button
                type="button"
                className={`chipToggle ${
                  crate.sourceMode === 'liked' ? 'active' : ''
                }`}
                onClick={() => onSwitchDemoSource('liked', '', false)}
              >
                💚 Liked Songs ({DEMO_LIKED_TRACK_COUNT})
              </button>
              {DEMO_PLAYLIST_PRESETS.map((preset) => {
                const isActive =
                  crate.sourceMode === 'playlist' &&
                  activeDemoPresetId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`chipToggle ${isActive ? 'active' : ''}`}
                    onClick={() =>
                      onSwitchDemoSource('playlist', preset.url, false)
                    }
                    title={preset.description}
                  >
                    {preset.shortLabel}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Mashup Compatibility Showcase (when both Song A and Song B are selected) */}
      {analysis && trackA && trackB && (
        <div className="card mashupShowcaseCard">
          <div className="mashupShowcaseHeader">
            <div>
              <div className="badgeRow">
                <span className="heroBadge">MASHUP COMPATIBILITY</span>
                <span
                  className={`cohesionScoreBadge tier-${analysis.cohesion.tier}`}
                >
                  {analysis.cohesion.totalScore}% •{' '}
                  {tierLabel(analysis.cohesion.tier).toUpperCase()}
                </span>
              </div>
              <h3 className="mashupVerdictTitle">{analysis.verdictTitle}</h3>
              <p className="mutedSmall">{analysis.verdictSummary}</p>
            </div>

            <div className="summaryPrimaryActions">
              <button
                type="button"
                className="button spotifyBtn"
                onClick={() => void handleDownloadVisual()}
                disabled={isExportingImage}
              >
                {isExportingImage
                  ? 'Rendering Mashup PNG…'
                  : '⬇ Download Mashup Visual (PNG)'}
              </button>
              <button
                type="button"
                className="button secondary small"
                onClick={() => void handleCopyNotes()}
              >
                {copiedNotes ? '✓ Copied Notes' : '📋 Copy Mashup Notes'}
              </button>
              <button
                type="button"
                className="button secondary small"
                onClick={onSwapTracks}
              >
                ⇄ Swap A / B
              </button>
              <button
                type="button"
                className="button secondary small"
                onClick={() => onSelectTrackB(null)}
              >
                Change Song B
              </button>
              <button
                type="button"
                className="button secondary small"
                onClick={() => {
                  onSelectTrackA(null)
                  onSelectTrackB(null)
                }}
              >
                Change Song A
              </button>
            </div>
          </div>

          {exportStatus && (
            <div className="playlistCreatedBanner" role="status">
              <div className="createdTitle">{exportStatus}</div>
              <span className="mutedSmall">
                1800×1800 high-resolution PNG mashup card saved.
              </span>
            </div>
          )}

          {exportError && (
            <div className="errorBox" role="alert" style={{ marginTop: 12 }}>
              {exportError}
            </div>
          )}

          {/* Dual Deck Stage */}
          <div className="mashupDeckGrid">
            {renderDeckCard(trackA, 'SONG A • ANCHOR', 'deckA')}

            <div className="mashupCenterBridge">
              <div className="mashupScoreRingWrap">
                <svg
                  viewBox="0 0 120 120"
                  className="mashupScoreRingSvg"
                  aria-hidden="true"
                >
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke="rgba(255,255,255,0.1)"
                    strokeWidth="9"
                  />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke={
                      analysis.cohesion.tier === 'perfect'
                        ? '#4ade80'
                        : analysis.cohesion.tier === 'great'
                          ? '#38bdf8'
                          : analysis.cohesion.tier === 'good'
                            ? '#c084fc'
                            : analysis.cohesion.tier === 'moderate'
                              ? '#fbbf24'
                              : '#fb7185'
                    }
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={`${(Math.max(4, analysis.cohesion.totalScore) / 100) * 314.16} 314.16`}
                    transform="rotate(-90 60 60)"
                  />
                </svg>
                <div className="mashupScoreRingText">
                  <div className="mashupScorePct">
                    {analysis.cohesion.totalScore}%
                  </div>
                  <div className="mashupScoreTier">
                    {tierLabel(analysis.cohesion.tier)}
                  </div>
                </div>
              </div>
              <div className="mashupSyncBadge">
                Sync Target: <strong>{analysis.targetBpm} BPM</strong>
              </div>
            </div>

            {renderDeckCard(trackB, 'SONG B • PARTNER', 'deckB')}
          </div>

          {/* Camelot Wheel SVG + Explanation Breakdown */}
          <div className="mashupVisualGrid">
            <div className="camelotSvgCard">
              <div className="camelotWheelLabel">
                CAMELOT WHEEL HARMONIC MAP
              </div>
              <CamelotWheelSvg trackA={trackA} trackB={trackB} />
              <div className="camelotLegendRow">
                <span className="legendItem">
                  <span className="legendDot dotA" /> Song A ({trackA.camelot})
                </span>
                <span className="legendItem">
                  <span className="legendDot dotB" /> Song B ({trackB.camelot})
                </span>
                <span className="legendItem">
                  <span className="legendDot dotCompat" /> Compatible
                </span>
              </div>
              <div className="camelotHarmonicPill">
                {analysis.cohesion.harmonicLabel}
              </div>
            </div>

            <div className="explanationCard">
              <div className="scoreMeterList">
                <div className="scoreMeterRow">
                  <div className="scoreMeterHeader">
                    <span>Harmonic Key Alignment</span>
                    <strong>{analysis.cohesion.harmonicScore} / 50</strong>
                  </div>
                  <div className="scoreMeterBar">
                    <div
                      className="scoreMeterFill fillHarmonic"
                      style={{
                        width: `${(analysis.cohesion.harmonicScore / 50) * 100}%`,
                      }}
                    />
                  </div>
                  <p className="scoreMeterDesc">
                    {analysis.harmonicExplanation}
                  </p>
                </div>

                <div className="scoreMeterRow">
                  <div className="scoreMeterHeader">
                    <span>BPM &amp; Beatmatch Proximity</span>
                    <strong>{analysis.cohesion.bpmScore} / 40</strong>
                  </div>
                  <div className="scoreMeterBar">
                    <div
                      className="scoreMeterFill fillBpm"
                      style={{
                        width: `${(analysis.cohesion.bpmScore / 40) * 100}%`,
                      }}
                    />
                  </div>
                  <p className="scoreMeterDesc">{analysis.bpmExplanation}</p>
                </div>

                <div className="scoreMeterRow">
                  <div className="scoreMeterHeader">
                    <span>Energy Flow Continuity</span>
                    <strong>{analysis.cohesion.energyScore} / 10</strong>
                  </div>
                  <div className="scoreMeterBar">
                    <div
                      className="scoreMeterFill fillEnergy"
                      style={{
                        width: `${(analysis.cohesion.energyScore / 10) * 100}%`,
                      }}
                    />
                  </div>
                  <p className="scoreMeterDesc">{analysis.energyExplanation}</p>
                </div>
              </div>

              <div className="bpmSyncStrip">
                <span>
                  Deck A: <strong>{trackA.bpm} BPM</strong> (
                  {analysis.pitchAdjustAPct > 0 ? '+' : ''}
                  {analysis.pitchAdjustAPct}%)
                </span>
                <span className="syncArrow">
                  → <strong>{analysis.targetBpm} BPM</strong> ←
                </span>
                <span>
                  Deck B: <strong>{trackB.bpm} BPM</strong> (
                  {analysis.pitchAdjustBPct > 0 ? '+' : ''}
                  {analysis.pitchAdjustBPct}%)
                </span>
              </div>

              <div className="djTipCallout">
                <div className="djTipTitle">🎧 DJ Mashup Blueprint</div>
                <p>{analysis.djTip}</p>
                {analysis.semitoneShiftHint && (
                  <p className="djSemitoneHint">{analysis.semitoneShiftHint}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Anchor Banner (when Song A is picked and Song B is not yet picked) */}
      {trackA && !trackB && (
        <div className="card anchorCard">
          <div className="anchorTopRow">
            <div className="anchorTrackBlock">
              {trackA.albumArtUrl ? (
                <img
                  src={trackA.albumArtUrl}
                  alt=""
                  className="anchorArt"
                  onError={(e) =>
                    applyFallbackImageOnError(
                      e.currentTarget,
                      trackA.fallbackAlbumArtUrl,
                    )
                  }
                />
              ) : (
                <div className="anchorArt placeholderArt">♫</div>
              )}
              <div className="anchorTrackDetails">
                <div className="anchorEyebrow">
                  SONG A (ANCHOR) • PICK SONG B BELOW
                </div>
                <div className="anchorTitle">{trackA.name}</div>
                <div className="anchorArtist">
                  {trackA.artistNames} • {trackA.albumName}
                </div>
                <div className="anchorMetaPills">
                  <span className="camelotBadge">
                    {trackA.camelot} ({trackA.musicalKey})
                  </span>
                  <span className="bpmBadge">{trackA.bpm} BPM</span>
                  <span className="energyBadge">
                    Energy {Math.round(trackA.energy * 100)}%
                  </span>
                </div>
              </div>
            </div>

            <div className="anchorControls">
              <button
                type="button"
                className="button spotifyBtn small"
                onClick={handlePickTopPartner}
                disabled={mixablePartnerPool.length === 0}
              >
                ⚡ Pick #1 Best Mashup
              </button>
              <button
                type="button"
                className="button secondary small"
                onClick={() => {
                  onSelectTrackA(null)
                  onSelectTrackB(null)
                }}
              >
                Change Song A
              </button>
            </div>
          </div>

          {compatibleKeys && (
            <div className="camelotWheelBox mashupCompatBox">
              <span className="camelotWheelLabel">
                Mixable targets for {trackA.camelot} • {trackA.bpm} BPM:
              </span>
              <div className="compatPills">
                <span className="compatPill exact">
                  Lock: {compatibleKeys.exact}
                </span>
                <span className="compatPill rel">
                  Relative: {compatibleKeys.relative}
                </span>
                <span className="compatPill fifth">
                  ±1 Fifth: {compatibleKeys.fifthDown} /{' '}
                  {compatibleKeys.fifthUp}
                </span>
                <span className="compatPill">≤2 Semitones</span>
                {anchorBpmBounds && (
                  <span className="compatPill bpm">
                    BPM (±15%): {anchorBpmBounds.minBpm}–{anchorBpmBounds.maxBpm}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* External Track URL Box (shown when picking Song A) */}
      {!trackA && (
        <div className="card filterBarCard">
          <form onSubmit={(e) => void handleLoadExternalSubmit(e)}>
            <div className="playlistUrlHeader">
              <label htmlFor="mashupAnchorUrl" className="playlistUrlLabel">
                Paste any Spotify Track URL as Song A (or pick any song from
                your crate below)
              </label>
            </div>
            <div className="mashupAnchorInputRow">
              <input
                id="mashupAnchorUrl"
                type="text"
                className="input"
                placeholder="https://open.spotify.com/track/... or spotify:track:..."
                value={externalUrlInput}
                onChange={(e) => {
                  setExternalUrlInput(e.target.value)
                  setExternalError(null)
                }}
              />
              <button
                type="submit"
                className="button spotifyBtn small"
                disabled={loadingExternal || !externalUrlInput.trim()}
              >
                {loadingExternal ? 'Loading…' : 'Load Song A'}
              </button>
            </div>
            {crate.isDemo && (
              <div className="presetChipsRow">
                <span className="mutedSmall">Demo Anchor Presets:</span>
                {DEMO_ANCHOR_TRACK_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="chipToggle"
                    onClick={() => void onLoadExternalAnchorTrack(preset.url)}
                    title={preset.label}
                  >
                    {preset.shortLabel}
                  </button>
                ))}
              </div>
            )}
            {externalError && (
              <div
                className="errorBox"
                role="alert"
                style={{ marginTop: 10 }}
              >
                {externalError}
              </div>
            )}
          </form>
        </div>
      )}

      {/* Filter Bar */}
      <div className="card filterBarCard">
        <div className="filterGrid">
          <input
            type="search"
            className="input"
            placeholder="Search song, artist, album, or key (e.g. 8A, C min)…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search crate tracks"
          />

          <select
            className="select"
            value={camelotFilter}
            onChange={(e) =>
              setCamelotFilter(e.target.value as 'all' | CamelotCode)
            }
            aria-label="Filter by Song Key"
          >
            <option value="all">All Song Keys</option>
            {ALL_CAMELOT_CODES.map((code) => (
              <option key={code} value={code}>
                {code} — {camelotToPitchAndMode(code).musicalKey}
              </option>
            ))}
          </select>

          <select
            className="select"
            value={bpmFilter}
            onChange={(e) => setBpmFilter(e.target.value as BpmFilter)}
            aria-label="Filter by BPM"
          >
            <option value="all">All BPMs</option>
            <option value="slow">&lt; 100 BPM (Downtempo / Hip-Hop)</option>
            <option value="mid">100–119 BPM (Nu-Disco / Midtempo)</option>
            <option value="house">120–132 BPM (House / Techno)</option>
            <option value="fast">&gt; 132 BPM (Trance / DnB)</option>
          </select>

          {crate.sourceMode === 'both' && (
            <select
              className="select"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
              aria-label="Filter by source"
            >
              <option value="all">All Sources</option>
              <option value="liked">Liked Songs</option>
              <option value="playlist">Public Playlist</option>
            </select>
          )}

          {!trackA && (
            <select
              className="select"
              value={openerSort}
              onChange={(e) => setOpenerSort(e.target.value as OpenerSort)}
              aria-label="Sort anchor candidates"
            >
              <option value="default">Sort: Crate Order</option>
              <option value="bpm_asc">Sort: BPM (Low → High)</option>
              <option value="bpm_desc">Sort: BPM (High → Low)</option>
              <option value="camelot">Sort: Song Key</option>
              <option value="energy_desc">Sort: Energy (High → Low)</option>
            </select>
          )}
        </div>
      </div>

      {/* Candidate List: Song A grid or Ranked Song B partners */}
      <div className="card candidatesCard">
        <div className="candidatesHeader">
          <div>
            <h3>
              {trackA
                ? `Mixable Mashup Partners (${rankedPartners.length.toLocaleString()} matching)`
                : `Pick Song A from Your Crate (${sortedAnchorCandidates.length.toLocaleString()} shown)`}
            </h3>
            <p className="mutedSmall">
              {trackA && anchorBpmBounds
                ? `Showing crate songs directly harmonically mixable (Camelot compatible or ≤2 semitones) and within ±15% BPM (${anchorBpmBounds.minBpm}–${anchorBpmBounds.maxBpm} BPM) of "${trackA.name}".`
                : 'Select your anchor song, then MakeASet finds directly mixable partners by harmonic key and ±15% BPM.'}
            </p>
          </div>
        </div>

        {!trackA ? (
          sortedAnchorCandidates.length === 0 ? (
            <div className="emptyStateCard">
              No tracks match your current filters. Clear search or key/BPM
              filters to see your crate.
            </div>
          ) : (
            <>
              <div className="candidateGrid">
                {sortedAnchorCandidates
                  .slice(0, visibleLimit)
                  .map((track) => (
                    <div key={track.id} className="candidateCard">
                      <div className="candidateTop">
                        {track.albumArtUrl ? (
                          <img
                            src={track.albumArtUrl}
                            alt=""
                            className="candidateArt"
                            loading="lazy"
                            onError={(e) =>
                              applyFallbackImageOnError(
                                e.currentTarget,
                                track.fallbackAlbumArtUrl,
                              )
                            }
                          />
                        ) : (
                          <div className="candidateArt placeholderArt">♫</div>
                        )}
                        <div className="candidateInfo">
                          <div className="trackTitle" title={track.name}>
                            {track.name}
                          </div>
                          <div className="trackArtist" title={track.artistNames}>
                            {track.artistNames}
                          </div>
                          <div className="candidateBadges">
                            <span className="camelotBadge">
                              {track.camelot} • {track.musicalKey}
                            </span>
                            <span className="bpmBadge">{track.bpm} BPM</span>
                            <span className="energyBadge">
                              E {Math.round(track.energy * 100)}%
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="candidateActions">
                        <button
                          type="button"
                          className="button spotifyBtn small"
                          onClick={() => {
                            onSelectTrackA(track)
                            onSelectTrackB(null)
                          }}
                        >
                          Set as Song A →
                        </button>
                        <span className="mutedSmall">
                          {featureSourceTag(track)}
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
              {sortedAnchorCandidates.length > visibleLimit && (
                <div className="loadMoreRow">
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() =>
                      setLimitState({
                        key: filterKey,
                        limit: visibleLimit + INITIAL_VISIBLE_COUNT,
                      })
                    }
                  >
                    Show {Math.min(INITIAL_VISIBLE_COUNT, sortedAnchorCandidates.length - visibleLimit).toLocaleString()} More ({(sortedAnchorCandidates.length - visibleLimit).toLocaleString()} remaining)
                  </button>
                </div>
              )}
            </>
          )
        ) : rankedPartners.length === 0 ? (
          <div className="emptyStateCard">
            {mixablePartnerPool.length === 0 ? (
              <>
                No tracks in this crate are directly harmonically mixable
                (Camelot compatible or ≤2 semitones) and within ±15% BPM
                {anchorBpmBounds
                  ? ` (${anchorBpmBounds.minBpm}–${anchorBpmBounds.maxBpm} BPM)`
                  : ''}{' '}
                of &ldquo;{trackA.name}&rdquo;. Try picking a different Song A,
                switching crates, or tuning Song A&apos;s Key/BPM.
              </>
            ) : (
              <>
                No mixable mashup partners match your current search or key/BPM
                filters. Clear filters to see all{' '}
                {mixablePartnerPool.length.toLocaleString()} directly mixable
                tracks.
              </>
            )}
          </div>
        ) : (
          <>
            <div className="rankedList">
              {rankedPartners
                .slice(0, visibleLimit)
                .map(({ track, cohesion }, idx) => {
                  const isSelectedB = trackB?.id === track.id
                  return (
                    <div
                      key={track.id}
                      className={`rankedRow tier-${cohesion.tier} ${isSelectedB ? 'selectedPartner' : ''}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectTrackB(track)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onSelectTrackB(track)
                        }
                      }}
                    >
                      <div className="rankedLeft">
                        <div className="rankIndex">#{idx + 1}</div>
                        {track.albumArtUrl ? (
                          <img
                            src={track.albumArtUrl}
                            alt=""
                            className="trackThumbSmall"
                            loading="lazy"
                            onError={(e) =>
                              applyFallbackImageOnError(
                                e.currentTarget,
                                track.fallbackAlbumArtUrl,
                              )
                            }
                          />
                        ) : (
                          <div className="trackThumbSmall placeholderArt">♫</div>
                        )}
                        <div className="rankedTrackInfo">
                          <div className="trackTitle">{track.name}</div>
                          <div className="trackArtist">
                            {track.artistNames} • {track.albumName} •{' '}
                            {formatDuration(track.durationMs)}
                          </div>
                          <div className="cohesionSubtext">
                            <span>{cohesion.harmonicLabel}</span>
                            <span>•</span>
                            <span>{cohesion.bpmLabel}</span>
                            <span>•</span>
                            <span>{featureSourceTag(track)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="rankedRight">
                        <div className="candidateBadges">
                          <span className="camelotBadge">
                            {track.camelot} • {track.musicalKey}
                          </span>
                          <span className="bpmBadge">{track.bpm} BPM</span>
                        </div>

                        <div
                          className={`cohesionScoreBadge tier-${cohesion.tier}`}
                        >
                          <span className="scoreNumber">
                            {cohesion.totalScore}%
                          </span>
                          <span className="scoreTier">
                            {tierLabel(cohesion.tier)}
                          </span>
                        </div>

                        <button
                          type="button"
                          className={`button small ${isSelectedB ? 'secondary' : 'spotifyBtn'}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onSelectTrackB(track)
                          }}
                        >
                          {isSelectedB ? '✓ Selected' : 'View Mashup →'}
                        </button>
                      </div>
                    </div>
                  )
                })}
            </div>
            {rankedPartners.length > visibleLimit && (
              <div className="loadMoreRow">
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() =>
                    setLimitState({
                      key: filterKey,
                      limit: visibleLimit + INITIAL_VISIBLE_COUNT,
                    })
                  }
                >
                  Show {Math.min(INITIAL_VISIBLE_COUNT, rankedPartners.length - visibleLimit).toLocaleString()} More ({(rankedPartners.length - visibleLimit).toLocaleString()} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
