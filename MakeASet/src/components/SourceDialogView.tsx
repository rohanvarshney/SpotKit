// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useEffect, useState } from 'react'
import { parsePlaylistId, parseTrackId } from '../lib/camelotEngine'
import {
  formatCrateSyncAge,
  getCachedAnalyzedCrate,
} from '../lib/crateCache'
import {
  DEMO_ANCHOR_TRACK_PRESETS,
  DEMO_PLAYLIST_PRESETS,
} from '../mocks/demoData'
import type { BuildMode, SourceMode } from '../types/spotify'

interface SourceDialogViewProps {
  isDemo: boolean
  initialSourceMode: SourceMode
  initialPlaylistUrl: string
  initialBuildMode: BuildMode
  initialMaxTracks: number | null
  initialAnchorTrackUrl: string
  error: string | null
  onContinue: (
    sourceMode: SourceMode,
    playlistUrl: string,
    buildMode: BuildMode,
    maxTracks: number | null,
    anchorTrackUrl: string,
    skipAnimation?: boolean,
  ) => void
  onSwitchAccount: () => void
  onBackToHome: () => void
  onStartDemo?: () => void
}

const SUBSET_PRESETS = [10, 15, 20, 30, 50]

export function SourceDialogView({
  isDemo,
  initialSourceMode,
  initialPlaylistUrl,
  initialBuildMode,
  initialMaxTracks,
  initialAnchorTrackUrl,
  error,
  onContinue,
  onSwitchAccount,
  onBackToHome,
}: SourceDialogViewProps) {
  const [buildMode, setBuildMode] = useState<BuildMode>(initialBuildMode)
  const [sourceMode, setSourceMode] = useState<SourceMode>(initialSourceMode)
  const [playlistUrl, setPlaylistUrl] = useState<string>(initialPlaylistUrl)
  const [anchorTrackUrl, setAnchorTrackUrl] = useState<string>(
    initialAnchorTrackUrl,
  )
  const [limitEnabled, setLimitEnabled] = useState<boolean>(
    initialMaxTracks !== null && initialMaxTracks > 0,
  )
  const [customCountStr, setCustomCountStr] = useState<string>(
    initialMaxTracks && initialMaxTracks > 0 ? String(initialMaxTracks) : '15',
  )
  const [showAdvanced, setShowAdvanced] = useState<boolean>(
    Boolean(
      (initialBuildMode === 'auto' &&
        initialMaxTracks &&
        initialMaxTracks > 0) ||
        (initialBuildMode === 'song' && initialAnchorTrackUrl.trim()),
    ),
  )
  const [validationError, setValidationError] = useState<string | null>(null)
  const [cachedInfo, setCachedInfo] = useState<{
    trackCount: number
    analyzedAt: string
  } | null>(null)

  const trimmedUrl = playlistUrl.trim()
  const parsedPlaylistId = parsePlaylistId(trimmedUrl)
  const needsPlaylistUrl = sourceMode === 'playlist' || sourceMode === 'both'

  useEffect(() => {
    let cancelled = false
    if (isDemo || (needsPlaylistUrl && !parsedPlaylistId)) {
      return () => {
        cancelled = true
      }
    }
    void getCachedAnalyzedCrate(sourceMode, trimmedUrl)
      .then((found) => {
        if (!cancelled) {
          setCachedInfo(
            found
              ? {
                  trackCount: found.tracks.length,
                  analyzedAt: found.analyzedAt,
                }
              : null,
          )
        }
      })
      .catch(() => {
        if (!cancelled) setCachedInfo(null)
      })
    return () => {
      cancelled = true
    }
  }, [isDemo, sourceMode, trimmedUrl, needsPlaylistUrl, parsedPlaylistId])

  const trimmedAnchorUrl = anchorTrackUrl.trim()
  const parsedTrackId = parseTrackId(trimmedAnchorUrl)
  const isValidDemoAnchor = isDemo && /(demo_t\d+)/i.test(trimmedAnchorUrl)
  const anchorUrlValid =
    !trimmedAnchorUrl || Boolean(parsedTrackId) || isValidDemoAnchor

  const parsedCustomCount = Number.parseInt(customCountStr.trim(), 10)
  const effectiveMaxTracks: number | null =
    buildMode === 'auto' && limitEnabled
      ? Number.isFinite(parsedCustomCount) && parsedCustomCount >= 1
        ? parsedCustomCount
        : null
      : null

  const hasValidCache = Boolean(
    !isDemo && cachedInfo && !(needsPlaylistUrl && !parsedPlaylistId),
  )

  const handlePlaylistUrlChange = (val: string) => {
    setPlaylistUrl(val)
    setValidationError(null)
    const nextParsed = parsePlaylistId(val)
    if (nextParsed && sourceMode === 'liked') {
      setSourceMode('playlist')
    } else if (!val.trim() && sourceMode === 'playlist') {
      setSourceMode('liked')
    }
  }

  const handleSelectDemoPreset = (presetUrl: string) => {
    setPlaylistUrl(presetUrl)
    setValidationError(null)
    if (sourceMode === 'liked') {
      setSourceMode('playlist')
    }
  }

  const handleSelectSubsetPreset = (count: number | null) => {
    setValidationError(null)
    if (count === null) {
      setLimitEnabled(false)
    } else {
      setLimitEnabled(true)
      setCustomCountStr(String(count))
    }
  }

  const handleCustomCountChange = (val: string) => {
    setValidationError(null)
    setCustomCountStr(val)
    if (val.trim() === '') {
      return
    }
    setLimitEnabled(true)
  }

  const validateAndSubmit = (skipAnimation: boolean) => {
    if (needsPlaylistUrl && !parsedPlaylistId) {
      setValidationError(
        'Please paste a valid public Spotify Playlist URL (e.g. https://open.spotify.com/playlist/...) or switch back to Liked Songs.',
      )
      return
    }
    if (buildMode === 'auto' && limitEnabled) {
      if (!Number.isFinite(parsedCustomCount) || parsedCustomCount < 2) {
        setValidationError(
          'Please enter a track limit of at least 2 tracks, or choose Entire Crate.',
        )
        return
      }
    }
    if (buildMode === 'song' && trimmedAnchorUrl && !anchorUrlValid) {
      setValidationError(
        'Please paste a valid Spotify Track URL (e.g. https://open.spotify.com/track/...) or leave it blank to pick Song A from your crate.',
      )
      return
    }
    setValidationError(null)
    onContinue(
      sourceMode,
      trimmedUrl,
      buildMode,
      effectiveMaxTracks,
      trimmedAnchorUrl,
      skipAnimation,
    )
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    validateAndSubmit(false)
  }

  const modeHint =
    buildMode === 'auto'
      ? 'Sequences your crate by Camelot key and BPM with recursive lookahead.'
      : buildMode === 'manual'
        ? 'Pick an opener and build track-by-track with live Cohesion rankings.'
        : 'Pair any Song A with the best mashup partner and export a 1:1 PNG card.'

  const primaryCtaLabel = hasValidCache
    ? 'Open Cached Crate →'
    : buildMode === 'auto'
      ? 'Start Automatic Set →'
      : buildMode === 'manual'
        ? 'Start Manual Set →'
        : 'Open Mashup Finder →'

  return (
    <div className="dialogContainer">
      <form className="card dialogCard" onSubmit={handleSubmit}>
        <div className="dialogTopRow">
          <div className="heroBadge">
            {isDemo ? 'DEMO MODE' : 'SPOTIFY CONNECTED'}
          </div>
          <div className="row">
            {!isDemo && (
              <button
                type="button"
                className="button secondary small"
                onClick={onSwitchAccount}
              >
                Switch Account
              </button>
            )}
            <button
              type="button"
              className="button secondary small"
              onClick={onBackToHome}
            >
              {isDemo ? '← Exit Demo' : '← Back'}
            </button>
          </div>
        </div>

        <h2 className="dialogTitle">Set up your crate</h2>
        <p className="dialogLead">
          Pick a starting mode and source — you can switch modes anytime without
          re-scanning.
        </p>

        {/* Mode Picker */}
        <div className="setupFieldGroup">
          <span className="setupFieldLabel">Set Building Mode</span>
          <div
            className="segmentedControl"
            role="radiogroup"
            aria-label="Set Building Mode"
          >
            <button
              type="button"
              role="radio"
              aria-checked={buildMode === 'auto'}
              className={`segmentedOption ${buildMode === 'auto' ? 'selected' : ''}`}
              onClick={() => {
                setBuildMode('auto')
                setValidationError(null)
              }}
            >
              ⚡ Automatic
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={buildMode === 'manual'}
              className={`segmentedOption ${buildMode === 'manual' ? 'selected' : ''}`}
              onClick={() => {
                setBuildMode('manual')
                setValidationError(null)
              }}
            >
              🎛️ Manual
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={buildMode === 'song'}
              className={`segmentedOption ${buildMode === 'song' ? 'selected' : ''}`}
              onClick={() => {
                setBuildMode('song')
                setValidationError(null)
              }}
            >
              🎵 Song
            </button>
          </div>
          <div className="setupFieldHint">{modeHint}</div>
        </div>

        {/* Crate Source Picker */}
        <div className="setupFieldGroup">
          <span className="setupFieldLabel">Crate Source</span>
          <div
            className="segmentedControl"
            role="radiogroup"
            aria-label="Track Source Mode"
          >
            <button
              type="button"
              role="radio"
              aria-checked={sourceMode === 'liked'}
              className={`segmentedOption ${sourceMode === 'liked' ? 'selected' : ''}`}
              onClick={() => {
                setSourceMode('liked')
                setValidationError(null)
              }}
            >
              💚 Liked Songs
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={sourceMode === 'playlist'}
              className={`segmentedOption ${sourceMode === 'playlist' ? 'selected' : ''}`}
              onClick={() => {
                setSourceMode('playlist')
                setValidationError(null)
              }}
            >
              🔗 Public Playlist
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={sourceMode === 'both'}
              className={`segmentedOption ${sourceMode === 'both' ? 'selected' : ''}`}
              onClick={() => {
                setSourceMode('both')
                setValidationError(null)
              }}
            >
              ✨ Liked + Playlist
            </button>
          </div>

          {sourceMode === 'liked' ? (
            <div className="setupFieldHint">
              {isDemo
                ? 'Loads the built-in mock Liked Songs crate.'
                : 'Loads your saved Spotify Liked Songs.'}
            </div>
          ) : (
            <div className="playlistUrlBox" style={{ marginTop: 4 }}>
              <div className="playlistUrlHeader">
                <label htmlFor="playlistUrlInput" className="playlistUrlLabel">
                  Public Spotify Playlist URL
                </label>
              </div>

              <div className="playlistUrlInputRow">
                <input
                  id="playlistUrlInput"
                  type="text"
                  className="input"
                  placeholder="https://open.spotify.com/playlist/... or spotify:playlist:..."
                  value={playlistUrl}
                  onChange={(e) => handlePlaylistUrlChange(e.target.value)}
                />
                {playlistUrl && (
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() => handlePlaylistUrlChange('')}
                  >
                    Clear
                  </button>
                )}
              </div>

              {isDemo && (
                <div className="presetChipsRow">
                  <span className="mutedSmall">Mock Playlists:</span>
                  {DEMO_PLAYLIST_PRESETS.map((preset) => {
                    const isSelected = parsedPlaylistId === preset.id
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`chipToggle ${isSelected ? 'active' : ''}`}
                        onClick={() => handleSelectDemoPreset(preset.url)}
                        title={preset.description}
                      >
                        {preset.shortLabel}
                      </button>
                    )
                  })}
                </div>
              )}

              <div className="playlistUrlMeta">
                {trimmedUrl ? (
                  parsedPlaylistId ? (
                    <span className="urlValidText">
                      ✓ Playlist ID: <code>{parsedPlaylistId}</code>
                      {isDemo && ' (Demo preset)'}
                    </span>
                  ) : (
                    <span className="urlWarnText">
                      Could not detect a Spotify playlist ID in this URL yet.
                    </span>
                  )
                ) : (
                  <span className="mutedSmall">
                    {isDemo
                      ? 'Pick a mock playlist above or paste any Spotify playlist URL.'
                      : 'Paste any public user-created Spotify playlist URL.'}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Optional Settings */}
        {buildMode !== 'manual' && (
          <div className="advancedDisclosure">
            <button
              type="button"
              className="textLinkBtn"
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
            >
              {showAdvanced ? '▾' : '▸'}{' '}
              {buildMode === 'auto'
                ? 'Track limit'
                : 'Pre-load anchor song URL (optional)'}
              <span
                className={`advancedSummaryPill ${
                  (buildMode === 'auto' && limitEnabled && effectiveMaxTracks) ||
                  (buildMode === 'song' && trimmedAnchorUrl)
                    ? 'active'
                    : ''
                }`}
              >
                {buildMode === 'auto'
                  ? limitEnabled && effectiveMaxTracks
                    ? `Max ${effectiveMaxTracks} tracks`
                    : 'Entire crate'
                  : trimmedAnchorUrl
                    ? 'URL ready'
                    : 'Pick from crate'}
              </span>
            </button>

            {showAdvanced && buildMode === 'auto' && (
              <div className="advancedPanel">
                <div className="subsetControlsRow">
                  <div
                    className="subsetChipsGroup"
                    role="group"
                    aria-label="Track Limit Presets"
                  >
                    <button
                      type="button"
                      className={`chipToggle ${!limitEnabled ? 'active' : ''}`}
                      onClick={() => handleSelectSubsetPreset(null)}
                    >
                      ∞ Entire Crate
                    </button>
                    {SUBSET_PRESETS.map((count) => (
                      <button
                        key={count}
                        type="button"
                        className={`chipToggle ${
                          limitEnabled && parsedCustomCount === count
                            ? 'active'
                            : ''
                        }`}
                        onClick={() => handleSelectSubsetPreset(count)}
                      >
                        {count}
                      </button>
                    ))}
                  </div>

                  <label className="customLimitField">
                    <span className="mutedSmall">Custom:</span>
                    <input
                      type="number"
                      min={2}
                      max={2000}
                      className="input smallInput customLimitInput"
                      placeholder="e.g. 12"
                      value={limitEnabled ? customCountStr : ''}
                      onFocus={() => {
                        if (!limitEnabled) setLimitEnabled(true)
                      }}
                      onChange={(e) => handleCustomCountChange(e.target.value)}
                      aria-label="Custom maximum tracks"
                    />
                  </label>
                </div>
              </div>
            )}

            {showAdvanced && buildMode === 'song' && (
              <div className="advancedPanel">
                <div className="playlistUrlInputRow">
                  <input
                    id="anchorTrackInput"
                    type="text"
                    className="input"
                    placeholder="https://open.spotify.com/track/... or spotify:track:..."
                    value={anchorTrackUrl}
                    onChange={(e) => {
                      setAnchorTrackUrl(e.target.value)
                      setValidationError(null)
                    }}
                    aria-label="Anchor Song URL"
                  />
                  {anchorTrackUrl && (
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => {
                        setAnchorTrackUrl('')
                        setValidationError(null)
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {isDemo && (
                  <div className="presetChipsRow">
                    <span className="mutedSmall">Demo Anchors:</span>
                    {DEMO_ANCHOR_TRACK_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`chipToggle ${
                          trimmedAnchorUrl === preset.url ? 'active' : ''
                        }`}
                        onClick={() => {
                          setAnchorTrackUrl(preset.url)
                          setValidationError(null)
                        }}
                        title={preset.label}
                      >
                        {preset.shortLabel}
                      </button>
                    ))}
                  </div>
                )}
                {trimmedAnchorUrl && (
                  <div className="playlistUrlMeta">
                    {anchorUrlValid ? (
                      <span className="urlValidText">
                        ✓ Anchor track ready — MakeASet will match it against
                        your crate
                      </span>
                    ) : (
                      <span className="urlWarnText">
                        Could not detect a Spotify track ID in this URL yet.
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {(validationError || error) && (
          <div className="errorBox" role="alert">
            {validationError || error}
          </div>
        )}

        <div className="dialogFooter">
          <div className="dialogSummaryText">
            {hasValidCache && cachedInfo ? (
              <span className="urlValidText" style={{ fontSize: 12 }}>
                ⚡ Cached ({cachedInfo.trackCount.toLocaleString()} tracks •{' '}
                {formatCrateSyncAge(cachedInfo.analyzedAt)})
              </span>
            ) : (
              <span className="mutedSmall">
                All controls stay editable after loading.
              </span>
            )}
          </div>

          <div className="row">
            {isDemo && (
              <button
                type="button"
                className="button secondary small"
                onClick={() => validateAndSubmit(true)}
              >
                Skip Animation
              </button>
            )}
            <button type="submit" className="button spotifyBtn continueBtn">
              {primaryCtaLabel}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
