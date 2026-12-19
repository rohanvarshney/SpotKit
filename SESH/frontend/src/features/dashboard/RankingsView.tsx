// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useMemo, useState } from 'react'
import type { SummaryResult, TimeWindowKey, TopEntity } from '../../lib/spotify/types'
import { getScopeBucket, windowLabel, type RankingsScope } from './scopeUtils'
import { TopEntitiesChart } from './TopEntitiesChart'
import { TopEntitiesTable } from './TopEntitiesTable'

type EntityKind = 'songs' | 'albums' | 'artists'
type SortKey = 'time' | 'streams' | 'completion'

type Props = {
  summary: SummaryResult
  scope: RankingsScope
  onScopeChange: (scope: RankingsScope) => void
  isDemo?: boolean
}

export function RankingsView({ summary, scope, onScopeChange, isDemo }: Props) {
  const [kind, setKind] = useState<EntityKind>('songs')
  const [sortBy, setSortBy] = useState<SortKey>('time')
  const [searchQuery, setSearchQuery] = useState('')
  const [limit, setLimit] = useState<number>(25)

  const years = useMemo(
    () => Object.keys(summary.yearly).sort((a, b) => Number(b) - Number(a)),
    [summary.yearly],
  )

  const bucket = useMemo(() => getScopeBucket(summary, scope), [summary, scope])

  const filteredAndSorted = useMemo(() => {
    const raw: TopEntity[] = bucket[kind]
    const q = searchQuery.trim().toLowerCase()
    const filtered = q
      ? raw.filter((it) => it.label.toLowerCase().includes(q))
      : raw

    return [...filtered].sort((a, b) => {
      if (sortBy === 'streams') {
        return b.playCount - a.playCount || b.msPlayed - a.msPlayed
      }
      if (sortBy === 'completion') {
        const ra = a.playCount > 0 ? a.completedCount / a.playCount : 0
        const rb = b.playCount > 0 ? b.completedCount / b.playCount : 0
        return rb - ra || b.playCount - a.playCount
      }
      return b.msPlayed - a.msPlayed || b.playCount - a.playCount
    })
  }, [bucket, kind, searchQuery, sortBy])

  const activeScopeTitle =
    scope.kind === 'window' ? windowLabel(scope.key) : `Calendar Year ${scope.year}`

  const kindTitle =
    kind === 'songs' ? 'Top Songs' : kind === 'albums' ? 'Top Albums' : 'Top Artists'

  return (
    <div className="dashStack">
      <section className="card" style={{ padding: '20px 24px' }}>
        <div className="songsWindowBar" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
          <div className="segmented" role="tablist" aria-label="Entity category">
            <button
              type="button"
              className={kind === 'songs' ? 'segBtn active' : 'segBtn'}
              onClick={() => setKind('songs')}
            >
              🎵 Songs
            </button>
            <button
              type="button"
              className={kind === 'albums' ? 'segBtn active' : 'segBtn'}
              onClick={() => setKind('albums')}
            >
              💿 Albums
            </button>
            <button
              type="button"
              className={kind === 'artists' ? 'segBtn active' : 'segBtn'}
              onClick={() => setKind('artists')}
            >
              🎙️ Artists
            </button>
          </div>

          <div className="scopeRow">
            <label className="label">
              Time Scope
              <select
                className="select"
                value={scope.kind === 'window' ? `w:${scope.key}` : `y:${scope.year}`}
                onChange={(e) => {
                  const v = e.target.value
                  if (v.startsWith('w:')) {
                    onScopeChange({ kind: 'window', key: v.slice(2) as TimeWindowKey })
                  } else if (v.startsWith('y:')) {
                    onScopeChange({ kind: 'year', year: v.slice(2) })
                  }
                }}
              >
                <optgroup label="Rolling Windows">
                  {(
                    ['last_1_month', 'last_1_year', 'last_5_years', 'all_time'] as TimeWindowKey[]
                  ).map((k) => (
                    <option key={k} value={`w:${k}`}>
                      {windowLabel(k)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Calendar Year">
                  {years.map((y) => (
                    <option key={y} value={`y:${y}`}>
                      {y}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>

            <label className="label">
              Show Top
              <select
                className="select"
                style={{ minWidth: 110 }}
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
              >
                {[10, 25, 50].map((n) => (
                  <option key={n} value={n}>
                    Top {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="songsListToolbar" style={{ marginTop: 14, marginBottom: 0, paddingBottom: 0, borderBottom: 0 }}>
          <div className="songsFilterChips" role="group" aria-label="Sort rankings by">
            <span className="toolbarPrefix">Sort by:</span>
            <button
              type="button"
              className={sortBy === 'time' ? 'songFilterChip active' : 'songFilterChip'}
              onClick={() => setSortBy('time')}
            >
              ⏱️ Listening Time
            </button>
            <button
              type="button"
              className={sortBy === 'streams' ? 'songFilterChip active' : 'songFilterChip'}
              onClick={() => setSortBy('streams')}
            >
              🔁 Streams
            </button>
            <button
              type="button"
              className={sortBy === 'completion' ? 'songFilterChip active' : 'songFilterChip'}
              onClick={() => setSortBy('completion')}
            >
              ✓ Completion %
            </button>
          </div>

          <input
            type="search"
            className="input songsSearchBox"
            placeholder={`Search ${kind} in ${activeScopeTitle}…`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label={`Search ${kind}`}
          />
        </div>
      </section>

      <div className="grid">
        <div className="gridCard">
          <div className="gridCardHeader">
            <div className="gridTitle">
              {kindTitle} by Listening Time ({activeScopeTitle})
            </div>
            <div className="gridSubtitle">
              Top {Math.min(limit, 15, filteredAndSorted.length)} visualized
            </div>
          </div>
          <TopEntitiesChart
            items={filteredAndSorted}
            topN={Math.min(limit, 15)}
          />
        </div>
        <div className="gridCard">
          <div className="gridCardHeader">
            <div className="gridTitle">Ranked {kindTitle} Breakdown</div>
            <div className="gridSubtitle">
              Click any row for yearly sparkline · Showing {Math.min(limit, filteredAndSorted.length)}
            </div>
          </div>
          <TopEntitiesTable
            items={filteredAndSorted}
            topN={limit}
            kind={kind}
            isDemo={isDemo}
          />
        </div>
      </div>
    </div>
  )
}
