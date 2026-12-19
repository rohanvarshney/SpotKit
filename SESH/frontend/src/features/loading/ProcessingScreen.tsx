// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import type { ProcessorProgress } from '../../lib/spotify/types'

type Props = {
  progress: ProcessorProgress | null
  isDemoPreview?: boolean
  onSkipDemoPreview?: () => void
  onCancel: () => void
}

const STAGES = [
  { id: 'unzip', label: 'Unpack ZIP Archive', icon: '📦' },
  { id: 'parse', label: 'Parse History JSON', icon: '🎵' },
  { id: 'analyze', label: 'Analyze Habits & Eras', icon: '🕒' },
  { id: 'aggregate', label: 'Rank Top Entities', icon: '🏆' },
] as const

export function ProcessingScreen({
  progress,
  isDemoPreview,
  onSkipDemoPreview,
  onCancel,
}: Props) {
  const processedFiles =
    progress !== null &&
    progress.stage !== 'done' &&
    typeof progress.processedFiles === 'number'
      ? progress.processedFiles
      : null
  const totalFiles =
    progress !== null &&
    progress.stage !== 'done' &&
    typeof progress.totalFiles === 'number'
      ? progress.totalFiles
      : null
  const streamsParsed =
    progress !== null &&
    progress.stage !== 'done' &&
    typeof progress.streamsParsed === 'number'
      ? progress.streamsParsed
      : 0
  const recentLogs =
    progress !== null &&
    progress.stage !== 'done' &&
    Array.isArray(progress.recentLogs)
      ? progress.recentLogs
      : []

  const hasFileProgress = processedFiles !== null && totalFiles !== null
  const percent =
    progress !== null &&
    progress.stage !== 'done' &&
    typeof progress.percent === 'number'
      ? progress.percent
      : hasFileProgress
        ? Math.max(8, Math.round((processedFiles / Math.max(1, totalFiles)) * 100))
        : progress?.stage === 'aggregate'
          ? 94
          : 15

  const activeIdx = STAGES.findIndex((s) => s.id === progress?.stage)

  return (
    <div className="loadingContainer">
      <section className="card loadingCard">
        <div className="loadingHeader">
          <div className="vinylSpinner" aria-hidden="true">
            <div className="vinylGroove" />
            <div className="vinylCenter" />
          </div>
          <div>
            <div className="heroBadge">
              {isDemoPreview
                ? 'DEMO ARCHIVE PREVIEW'
                : 'ANALYZING EXTENDED STREAMING HISTORY'}
            </div>
            <h2 className="loadingTitle">
              {isDemoPreview
                ? 'Loading SpotKit Demo Archive…'
                : 'Processing Archive in Browser…'}
            </h2>
            <p className="muted">
              {progress?.message ?? 'Reading streaming history files…'}
            </p>
          </div>
        </div>

        <div className="progressRow" style={{ marginTop: 22 }}>
          <div className="progressBar large">
            <div
              className="progressFill animated"
              style={{ width: `${Math.max(4, percent)}%` }}
            />
          </div>
          <div className="progressStatsRow">
            <span>{percent}% complete</span>
            <span>
              {hasFileProgress
                ? `${processedFiles} / ${totalFiles} history files parsed`
                : 'Working in background thread…'}
            </span>
          </div>
        </div>

        <div className="stageSteps fourCol">
          {STAGES.map((st, idx) => {
            const state =
              activeIdx > idx
                ? 'done'
                : activeIdx === idx
                  ? 'active'
                  : 'pending'
            return (
              <div key={st.id} className={`stageStep ${state}`}>
                <span className="stageIcon">
                  {state === 'done' ? '✓' : st.icon}
                </span>
                <span className="stageName">{st.label}</span>
              </div>
            )
          })}
        </div>

        <div className="loadingCounters">
          <div className="counterBox">
            <div className="counterValue">
              {hasFileProgress
                ? `${processedFiles} / ${totalFiles}`
                : '0'}
            </div>
            <div className="counterLabel">History Files Parsed</div>
          </div>
          <div className="counterBox">
            <div className="counterValue">
              {streamsParsed.toLocaleString()}
            </div>
            <div className="counterLabel">Music Streams Indexed</div>
          </div>
        </div>

        {recentLogs.length > 0 && (
          <div className="liveTicker">
            <div className="tickerTitle">LIVE STREAMING LOG</div>
            <ul className="tickerList">
              {recentLogs.map((item, i) => (
                <li key={`${i}-${item}`} className={i === 0 ? 'latest' : ''}>
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
          {isDemoPreview && onSkipDemoPreview && (
            <button
              type="button"
              className="button spotifyBtn small"
              onClick={onSkipDemoPreview}
            >
              Skip Preview →
            </button>
          )}
          <button
            type="button"
            className="button secondary small"
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
      </section>
    </div>
  )
}
