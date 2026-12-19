// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useId, useMemo, useState } from 'react'
import { InfoTooltip } from '../../components/InfoTooltip'
import type { SummaryResult } from '../../lib/spotify/types'
import { FootprintFormatsView } from './FootprintFormatsView'
import { HabitsRhythmView } from './HabitsRhythmView'
import { RankingsView } from './RankingsView'
import { getScopeBucket, windowLabel, type RankingsScope } from './scopeUtils'
import { TimelineTrendsView } from './TimelineTrendsView'

type DashboardTab = 'timeline' | 'rankings' | 'habits' | 'footprint'

type Props = {
  summary: SummaryResult
  isDemo?: boolean
  onStartDemo?: (withLoadingPreview: boolean) => void
  onUploadFile?: (file: File) => void
  onReset: () => void
}

function fmtDateSpan(minTsMs: number | null, maxTsMs: number | null): string {
  if (minTsMs === null || maxTsMs === null) return ''
  const fmt = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
  return `${fmt(minTsMs)} – ${fmt(maxTsMs)}`
}

export function Dashboard({
  summary,
  isDemo,
  onStartDemo,
  onUploadFile,
  onReset,
}: Props) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('timeline')
  const [rankingsScope, setRankingsScope] = useState<RankingsScope>({
    kind: 'window',
    key: 'all_time',
  })
  const uploadInputId = useId()

  const yearsCount = useMemo(() => Object.keys(summary.yearly).length, [summary.yearly])
  const dateSpan = useMemo(
    () => fmtDateSpan(summary.minTsMs, summary.maxTsMs),
    [summary.minTsMs, summary.maxTsMs],
  )
  const totalHours = Math.round(summary.totalMusicMsPlayed / 3_600_000)

  const rankingsBucket = useMemo(
    () => getScopeBucket(summary, rankingsScope),
    [summary, rankingsScope],
  )
  const rankingsScopeTitle =
    rankingsScope.kind === 'window'
      ? windowLabel(rankingsScope.key)
      : `Calendar Year ${rankingsScope.year}`

  const handleExploreYear = (year: string) => {
    setRankingsScope({ kind: 'year', year })
    setActiveTab('rankings')
  }

  const headerTitle =
    activeTab === 'timeline'
      ? 'Your Listening Timeline & Eras'
      : activeTab === 'rankings'
        ? 'Top Songs, Albums & Artists'
        : activeTab === 'habits'
          ? 'Listening Habits & Circadian Rhythm'
          : 'Devices, Travel & Content Formats'

  const headerTooltip =
    activeTab === 'timeline'
      ? {
          title: 'Timeline & Eras',
          body: 'Explore how your listening volume, top artists, and musical discovery evolved month-by-month and across calendar years.',
        }
      : activeTab === 'rankings'
        ? {
            title: 'Scoped Rankings',
            body: 'Rankings and KPI cards dynamically recalculate for any rolling window or calendar year. Click any row to inspect its yearly listening sparkline.',
          }
        : activeTab === 'habits'
          ? {
              title: 'Listening Habits',
              body: 'Analyzes timestamps, shuffle, skips, track completion, offline mode, and continuous sessions (>30 min break starts a new session).',
            }
          : {
              title: 'Footprint & Formats',
              body: 'Breaks down your Spotify platforms, raw device strings, conn_country regions, and non-music streams (podcasts, audiobooks, video).',
            }

  const headerLead =
    activeTab === 'timeline'
      ? 'Track your listening volume, artist dominance, discovery vs. comfort ratio, and musical eras over time.'
      : activeTab === 'rankings'
        ? `Ranked by total listening time across ${rankingsScopeTitle}. Click any row for yearly breakdown and skip details.`
        : activeTab === 'habits'
          ? 'Uncover your circadian listening clock, 7×24 weekly heatmap, streaks, binge sessions, and playback DNA.'
          : 'See how your listening devices evolved, where in the world you tuned in, and your podcast & video footprint.'

  return (
    <div className="dashboardWrap">
      {/* Top-level 4-tab SpotKit Switcher */}
      <div className="topMusicNav fourTabs" role="tablist" aria-label="SESH analytics sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'timeline'}
          className={`topMusicTab ${activeTab === 'timeline' ? 'active' : ''}`}
          onClick={() => setActiveTab('timeline')}
        >
          <span className="topMusicTabIcon" aria-hidden="true">📈</span>
          <span className="topMusicTabBody">
            <span className="topMusicTabTitle">Timeline &amp; Trends</span>
            <span className="topMusicTabSub">Volume, Eras &amp; Discovery</span>
          </span>
          <span className="topMusicTabCount">{yearsCount}y</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rankings'}
          className={`topMusicTab ${activeTab === 'rankings' ? 'active' : ''}`}
          onClick={() => setActiveTab('rankings')}
        >
          <span className="topMusicTabIcon" aria-hidden="true">🏆</span>
          <span className="topMusicTabBody">
            <span className="topMusicTabTitle">Rankings</span>
            <span className="topMusicTabSub">Songs, Albums &amp; Artists</span>
          </span>
          <span className="topMusicTabCount">{summary.uniqueSongs.toLocaleString()}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'habits'}
          className={`topMusicTab ${activeTab === 'habits' ? 'active' : ''}`}
          onClick={() => setActiveTab('habits')}
        >
          <span className="topMusicTabIcon" aria-hidden="true">🕒</span>
          <span className="topMusicTabBody">
            <span className="topMusicTabTitle">Habits &amp; Rhythm</span>
            <span className="topMusicTabSub">Clock, Streaks &amp; Playback DNA</span>
          </span>
          <span className="topMusicTabCount">
            {summary.habits.longestStreak ? `${summary.habits.longestStreak.days}d` : '24h'}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'footprint'}
          className={`topMusicTab ${activeTab === 'footprint' ? 'active' : ''}`}
          onClick={() => setActiveTab('footprint')}
        >
          <span className="topMusicTabIcon" aria-hidden="true">🌍</span>
          <span className="topMusicTabBody">
            <span className="topMusicTabTitle">Footprint &amp; Formats</span>
            <span className="topMusicTabSub">Devices, Travel &amp; Podcasts</span>
          </span>
          <span className="topMusicTabCount">{summary.countries.length}</span>
        </button>
      </div>

      {/* Standardized SpotKit Top Summary Header Card */}
      <section className="card dashTopCard">
        <div className="dashHeader">
          <div>
            <div className="userBadgeRow">
              <span className="heroBadge">
                {isDemo ? 'DEMO MODE' : 'ARCHIVE LOADED'}
              </span>
              <span className="userName">
                {summary.sourceLabel || 'Extended Streaming History'}
              </span>
              {dateSpan && (
                <span className="muted" style={{ fontSize: 12 }}>
                  • {dateSpan}
                  {summary.parsedFilesCount
                    ? ` • ${summary.parsedFilesCount} files`
                    : ''}
                </span>
              )}
            </div>

            <h2 className="dashTitle">
              {headerTitle}
              <InfoTooltip title={headerTooltip.title} body={headerTooltip.body} />
            </h2>
            <p className="muted">{headerLead}</p>
          </div>

          <div className="dashActions">
            {isDemo && onUploadFile && (
              <>
                <label className="button spotifyBtn small" htmlFor={uploadInputId}>
                  Upload Your Own ZIP
                </label>
                <input
                  id={uploadInputId}
                  type="file"
                  accept=".zip,application/zip"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) onUploadFile(f)
                  }}
                />
              </>
            )}
            {isDemo && onStartDemo && (
              <button
                type="button"
                className="button small"
                onClick={() => onStartDemo(true)}
                title="Replay the animated ZIP archive processing preview"
              >
                ↻ Replay Demo
              </button>
            )}
            {!isDemo && onStartDemo && (
              <button
                type="button"
                className="button demoBtn small"
                onClick={() => onStartDemo(false)}
                title="Explore SESH with the 6-year SpotKit Demo Archive — your loaded archive stays safe"
              >
                ▶ Try Interactive Demo
              </button>
            )}
            <button
              type="button"
              className="button secondary small"
              onClick={onReset}
            >
              {isDemo ? '← Exit Demo' : 'Upload Another ZIP'}
            </button>
          </div>
        </div>

        {/* Dynamic 4-Card KPI Strip */}
        {activeTab === 'rankings' ? (
          <div className="kpiGrid">
            <div className="kpiCard">
              <div className="kpiValue accent">
                {rankingsBucket.stats.totalPlays.toLocaleString()}
              </div>
              <div className="kpiLabel">Streams ({rankingsScopeTitle})</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {Math.round(rankingsBucket.stats.totalMsPlayed / 3_600_000).toLocaleString()} hrs
              </div>
              <div className="kpiLabel">Listening Time</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {rankingsBucket.stats.uniqueSongs.toLocaleString()}
              </div>
              <div className="kpiLabel">Unique Songs</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {rankingsBucket.stats.uniqueArtists.toLocaleString()}
              </div>
              <div className="kpiLabel">Unique Artists</div>
            </div>
          </div>
        ) : activeTab === 'habits' ? (
          <div className="kpiGrid">
            <div className="kpiCard">
              <div className="kpiValue accent" style={{ fontSize: 20 }}>
                {summary.habits.chronotype.label}
              </div>
              <div className="kpiLabel">
                Peak at {summary.habits.chronotype.peakHourLabel}
              </div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {Math.round(summary.habits.completionRate * 100)}%
              </div>
              <div className="kpiLabel">Track Completion Rate</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {Math.round(summary.habits.shuffleRate * 100)}%
              </div>
              <div className="kpiLabel">Shuffle Play Rate</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {Math.round(summary.habits.skipRate * 100)}%
              </div>
              <div className="kpiLabel">Skip Rate</div>
            </div>
          </div>
        ) : activeTab === 'footprint' ? (
          <div className="kpiGrid">
            <div className="kpiCard">
              <div className="kpiValue accent" style={{ fontSize: 20 }}>
                {summary.platforms[0]?.label ?? '—'}
              </div>
              <div className="kpiLabel">Top Platform</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">{summary.countries.length}</div>
              <div className="kpiLabel">Countries / Regions</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {summary.nonMusic.podcastPlays.toLocaleString()}
              </div>
              <div className="kpiLabel">Podcast Episodes</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {Math.round(summary.habits.offlineRate * 100)}%
              </div>
              <div className="kpiLabel">Offline Streams</div>
            </div>
          </div>
        ) : (
          <div className="kpiGrid">
            <div className="kpiCard">
              <div className="kpiValue accent">
                {summary.totalMusicPlays.toLocaleString()}
              </div>
              <div className="kpiLabel">Total Music Streams</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">{totalHours.toLocaleString()} hrs</div>
              <div className="kpiLabel">Total Listening Time</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {summary.uniqueArtists.toLocaleString()}
              </div>
              <div className="kpiLabel">Unique Artists Heard</div>
            </div>
            <div className="kpiCard">
              <div className="kpiValue">
                {summary.habits.activeDays.toLocaleString()}
              </div>
              <div className="kpiLabel">Active Listening Days</div>
            </div>
          </div>
        )}
      </section>

      {activeTab === 'timeline' && (
        <TimelineTrendsView
          summary={summary}
          isDemo={isDemo}
          onExploreYear={handleExploreYear}
        />
      )}
      {activeTab === 'rankings' && (
        <RankingsView
          summary={summary}
          scope={rankingsScope}
          onScopeChange={setRankingsScope}
          isDemo={isDemo}
        />
      )}
      {activeTab === 'habits' && <HabitsRhythmView summary={summary} />}
      {activeTab === 'footprint' && <FootprintFormatsView summary={summary} />}
    </div>
  )
}
