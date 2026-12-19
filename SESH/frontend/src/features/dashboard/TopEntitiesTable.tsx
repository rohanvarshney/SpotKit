// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { Fragment, useState } from 'react'
import { applyFallbackImageOnError } from '../../../../../shared/demoArtwork'
import type { TopEntity } from '../../lib/spotify/types'
import { getDemoArtworkForEntity } from '../../mocks/demoData'

type EntityKind = 'songs' | 'albums' | 'artists'

type Props = {
  items: TopEntity[]
  topN: number
  kind: EntityKind
  isDemo?: boolean
}

function fmtDuration(ms: number): string {
  const minutes = ms / 60_000
  if (minutes >= 60) {
    return `${(minutes / 60).toFixed(1)} h`
  }
  return `${Math.round(minutes).toLocaleString()} m`
}

function fmtShortDate(tsMs: number): string {
  return new Date(tsMs).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  })
}

function fmtSpan(firstTsMs: number, lastTsMs: number): string {
  const y1 = new Date(firstTsMs).getFullYear()
  const y2 = new Date(lastTsMs).getFullYear()
  return y1 === y2 ? String(y1) : `${y1}–${y2}`
}

export function TopEntitiesTable({ items, topN, kind, isDemo }: Props) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const slice = items.slice(0, topN)

  return (
    <div className="tableWrap">
      <table className="table">
        <thead>
          <tr>
            <th style={{ width: 50 }}>Rank</th>
            <th>{kind === 'artists' ? 'Artist' : 'Title / Artist'}</th>
            <th style={{ width: 82, textAlign: 'right' }}>Time</th>
            <th style={{ width: 78, textAlign: 'right' }}>Streams</th>
            <th style={{ width: 92, textAlign: 'right' }}>Complete</th>
            <th style={{ width: 76, textAlign: 'right' }}>Span</th>
          </tr>
        </thead>
        <tbody>
          {slice.map((it, idx) => {
            const rankClass =
              idx === 0
                ? 'rankBadge top1'
                : idx === 1
                  ? 'rankBadge top2'
                  : idx === 2
                    ? 'rankBadge top3'
                    : 'rankBadge'
            const completionPct =
              it.playCount > 0
                ? Math.round((it.completedCount / it.playCount) * 100)
                : 0
            const isExpanded = expandedKey === it.key
            const art = isDemo
              ? getDemoArtworkForEntity(kind, it.title, it.subtitle, it.albumName)
              : null

            const yearlyEntries = it.yearlyMs
              ? Object.entries(it.yearlyMs).sort((a, b) => Number(a[0]) - Number(b[0]))
              : []
            const maxYearMs = yearlyEntries.reduce((m, [, v]) => Math.max(m, v), 1)

            return (
              <Fragment key={it.key}>
                <tr
                  className={isExpanded ? 'entityRow expanded' : 'entityRow'}
                  onClick={() => setExpandedKey(isExpanded ? null : it.key)}
                >
                  <td>
                    <span className={rankClass}>#{idx + 1}</span>
                  </td>
                  <td>
                    <div className="entityCellWrap">
                      {art && (
                        <img
                          src={art.url}
                          alt=""
                          className="entityThumb"
                          onError={(e) =>
                            applyFallbackImageOnError(e.currentTarget, art.fallbackUrl)
                          }
                        />
                      )}
                      <div className="entityTextStack">
                        <div className="cellTitle">{it.title}</div>
                        {kind !== 'artists' && (
                          <div className="cellSub">{it.subtitle}</div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="cellMetric" style={{ textAlign: 'right' }}>
                    {fmtDuration(it.msPlayed)}
                  </td>
                  <td className="cellMetric" style={{ textAlign: 'right' }}>
                    {it.playCount.toLocaleString()}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div className="completionCell">
                      <span className="cellMetric">{completionPct}%</span>
                      <div className="miniBarTrack">
                        <div
                          className="miniBarFill"
                          style={{ width: `${completionPct}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="cellMetric muted" style={{ textAlign: 'right' }}>
                    {fmtSpan(it.firstTsMs, it.lastTsMs)}
                  </td>
                </tr>

                {isExpanded && (
                  <tr className="entityDetailRow">
                    <td colSpan={6}>
                      <div className="entityDetailDrawer">
                        <div className="entityDetailStats">
                          <span>
                            <strong>First heard:</strong> {fmtShortDate(it.firstTsMs)}
                          </span>
                          <span>
                            <strong>Last played:</strong> {fmtShortDate(it.lastTsMs)}
                          </span>
                          <span>
                            <strong>Skips:</strong> {it.skipCount.toLocaleString()} (
                            {it.playCount > 0
                              ? Math.round((it.skipCount / it.playCount) * 100)
                              : 0}
                            %)
                          </span>
                          <span>
                            <strong>Avg play:</strong>{' '}
                            {it.playCount > 0
                              ? `${Math.round(it.msPlayed / it.playCount / 1000)}s`
                              : '—'}
                          </span>
                        </div>
                        {yearlyEntries.length > 0 && (
                          <div className="sparklineRow">
                            <span className="sparklineLabel">Yearly hours:</span>
                            <div className="sparklineBars">
                              {yearlyEntries.map(([yr, ms]) => (
                                <div
                                  key={yr}
                                  className="sparkBarCol"
                                  title={`${yr}: ${(ms / 3_600_000).toFixed(1)} hrs`}
                                >
                                  <div className="sparkBarTrack">
                                    <div
                                      className="sparkBarFill"
                                      style={{
                                        height: `${Math.max(12, Math.round((ms / maxYearMs) * 100))}%`,
                                      }}
                                    />
                                  </div>
                                  <span className="sparkBarYear">{yr.slice(-2)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
