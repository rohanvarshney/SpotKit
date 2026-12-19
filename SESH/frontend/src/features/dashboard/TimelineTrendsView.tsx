// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { applyFallbackImageOnError } from '../../../../../shared/demoArtwork'
import { InfoTooltip } from '../../components/InfoTooltip'
import type { SummaryResult } from '../../lib/spotify/types'
import { getDemoArtworkForEntity } from '../../mocks/demoData'

type Props = {
  summary: SummaryResult
  isDemo?: boolean
  onExploreYear: (year: string) => void
}

const SERIES_COLORS = [
  '#1ed760',
  '#a855f7',
  '#38bdf8',
  '#f59e0b',
  '#f472b6',
  '#2dd4bf',
  '#fb923c',
  '#facc15',
]

const TOOLTIP_STYLE = {
  background: '#161622',
  border: '1px solid rgba(255,255,255,0.16)',
  borderRadius: 12,
  color: 'rgba(255,255,255,0.94)',
  boxShadow: '0 12px 28px rgba(0,0,0,0.6)',
  fontSize: 12,
}

export function TimelineTrendsView({ summary, isDemo, onExploreYear }: Props) {
  const [granularity, setGranularity] = useState<'monthly' | 'yearly'>('monthly')
  const [volumeMetric, setVolumeMetric] = useState<'hours' | 'streams' | 'artists'>('hours')
  const [discoveryMode, setDiscoveryMode] = useState<'artists' | 'songs'>('artists')
  const [selectedArtistKeys, setSelectedArtistKeys] = useState<string[]>(() =>
    summary.topArtistsTimeline.slice(0, 5).map((a) => a.key),
  )

  const volumeData = useMemo(() => {
    if (granularity === 'monthly') {
      return summary.monthlyTimeline.map((m) => ({
        name: m.label,
        hours: Number((m.msPlayed / 3_600_000).toFixed(1)),
        streams: m.playCount,
        artists: m.uniqueArtists,
        topArtist: m.topArtist,
      }))
    }
    return summary.yearlyTrends.map((y) => ({
      name: y.year,
      hours: Number((y.msPlayed / 3_600_000).toFixed(1)),
      streams: y.playCount,
      artists: y.uniqueArtists,
      topArtist: y.topArtist,
    }))
  }, [summary, granularity])

  const activeArtists = useMemo(() => {
    const valid = summary.topArtistsTimeline.filter((a) =>
      selectedArtistKeys.includes(a.key),
    )
    return valid.length > 0 ? valid : summary.topArtistsTimeline.slice(0, 5)
  }, [summary.topArtistsTimeline, selectedArtistKeys])

  const artistTrajectoryData = useMemo(() => {
    return summary.yearlyTrends.map((yt) => {
      const row: Record<string, string | number> = { year: yt.year }
      for (const art of activeArtists) {
        row[art.name] = Number(((art.yearlyMs[yt.year] ?? 0) / 3_600_000).toFixed(1))
      }
      return row
    })
  }, [summary.yearlyTrends, activeArtists])

  const discoveryData = useMemo(() => {
    return summary.yearlyTrends.map((yt) => ({
      year: yt.year,
      newCount: discoveryMode === 'artists' ? yt.newArtists : yt.newSongs,
      returningCount:
        discoveryMode === 'artists' ? yt.returningArtists : yt.returningSongs,
    }))
  }, [summary.yearlyTrends, discoveryMode])

  const toggleArtistPill = (key: string) => {
    setSelectedArtistKeys((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((k) => k !== key) : prev
      }
      if (prev.length >= 8) {
        return [...prev.slice(1), key]
      }
      return [...prev, key]
    })
  }

  const metricLabel =
    volumeMetric === 'hours'
      ? 'Hours Listened'
      : volumeMetric === 'streams'
        ? 'Total Streams'
        : 'Unique Artists'

  return (
    <div className="dashStack">
      {/* Listening Volume Over Time */}
      <section className="gridCard">
        <div className="chartHeaderRow">
          <div>
            <div className="gridTitle">
              Listening Volume Over Time
              <InfoTooltip
                title="Listening Timeline"
                body="Track how your listening hours, total streams, and artist variety evolved month-by-month or year-by-year across your entire archive."
              />
            </div>
            <div className="gridSubtitle">
              {granularity === 'monthly'
                ? `${summary.monthlyTimeline.length} months tracked`
                : `${summary.yearlyTrends.length} calendar years tracked`}
            </div>
          </div>

          <div className="chartToolbar">
            <div className="segmented compact">
              <button
                type="button"
                className={granularity === 'monthly' ? 'segBtn active' : 'segBtn'}
                onClick={() => setGranularity('monthly')}
              >
                Monthly
              </button>
              <button
                type="button"
                className={granularity === 'yearly' ? 'segBtn active' : 'segBtn'}
                onClick={() => setGranularity('yearly')}
              >
                Yearly
              </button>
            </div>
            <div className="segmented compact">
              <button
                type="button"
                className={volumeMetric === 'hours' ? 'segBtn active' : 'segBtn'}
                onClick={() => setVolumeMetric('hours')}
              >
                Hours
              </button>
              <button
                type="button"
                className={volumeMetric === 'streams' ? 'segBtn active' : 'segBtn'}
                onClick={() => setVolumeMetric('streams')}
              >
                Streams
              </button>
              <button
                type="button"
                className={volumeMetric === 'artists' ? 'segBtn active' : 'segBtn'}
                onClick={() => setVolumeMetric('artists')}
              >
                Artists
              </button>
            </div>
          </div>
        </div>

        <div className="chartWrap" style={{ marginTop: 12 }}>
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={volumeData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="seshVolGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1ed760" stopOpacity={0.45} />
                  <stop offset="95%" stopColor="#1ed760" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: 'rgba(255,255,255,0.62)', fontSize: 11 }}
                stroke="rgba(255,255,255,0.12)"
                minTickGap={24}
              />
              <YAxis
                tick={{ fill: 'rgba(255,255,255,0.62)', fontSize: 11 }}
                stroke="rgba(255,255,255,0.12)"
                width={52}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelStyle={{ color: '#4ade80', fontWeight: 700, marginBottom: 4 }}
                formatter={(value, _name, item) => {
                  const topA = (item?.payload as { topArtist?: string } | undefined)?.topArtist
                  const unit = volumeMetric === 'hours' ? ' hrs' : ''
                  const base = `${Number(value).toLocaleString()}${unit}`
                  return [topA ? `${base} · #1: ${topA}` : base, metricLabel]
                }}
              />
              <Area
                type="monotone"
                dataKey={volumeMetric}
                stroke="#1ed760"
                strokeWidth={2.2}
                fill="url(#seshVolGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Two-Column Row: Artist Dominance + Discovery vs Comfort */}
      <div className="grid">
        <section className="gridCard">
          <div className="chartHeaderRow">
            <div>
              <div className="gridTitle">
                Artist Dominance Over Time
                <InfoTooltip
                  title="Artist Trajectory"
                  body="Compare how your top all-time artists rose, peaked, or stayed evergreen across calendar years (up to 8 artists at once)."
                />
              </div>
              <div className="gridSubtitle">Hours listened per calendar year</div>
            </div>
          </div>

          <div className="artistPillStrip" role="group" aria-label="Toggle artists on chart">
            {summary.topArtistsTimeline.slice(0, 12).map((art) => {
              const activeIdx = activeArtists.findIndex((a) => a.key === art.key)
              const isActive = activeIdx !== -1
              const color = isActive ? SERIES_COLORS[activeIdx % SERIES_COLORS.length] : undefined
              return (
                <button
                  key={art.key}
                  type="button"
                  className={isActive ? 'artistFilterPill active' : 'artistFilterPill'}
                  style={
                    isActive
                      ? { borderColor: color, color, background: `${color}18` }
                      : undefined
                  }
                  onClick={() => toggleArtistPill(art.key)}
                >
                  {art.name}
                </button>
              )
            })}
          </div>

          <div className="chartWrap" style={{ marginTop: 10 }}>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={artistTrajectoryData} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="year"
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 11 }}
                  stroke="rgba(255,255,255,0.12)"
                />
                <YAxis
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 11 }}
                  stroke="rgba(255,255,255,0.12)"
                  width={44}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  labelStyle={{ color: '#4ade80', fontWeight: 700, marginBottom: 4 }}
                  formatter={(value) => [`${Number(value).toFixed(1)} hrs`]}
                />
                {activeArtists.map((art, idx) => (
                  <Line
                    key={art.key}
                    type="monotone"
                    dataKey={art.name}
                    stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                    strokeWidth={2.2}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="gridCard">
          <div className="chartHeaderRow">
            <div>
              <div className="gridTitle">
                Discovery vs. Comfort Listening
                <InfoTooltip
                  title="New vs. Returning"
                  body="Shows how many artists or songs you heard for the very first time in each year compared to returning favorites from earlier years."
                />
              </div>
              <div className="gridSubtitle">First-time discoveries vs. returning staples</div>
            </div>
            <div className="segmented compact">
              <button
                type="button"
                className={discoveryMode === 'artists' ? 'segBtn active' : 'segBtn'}
                onClick={() => setDiscoveryMode('artists')}
              >
                Artists
              </button>
              <button
                type="button"
                className={discoveryMode === 'songs' ? 'segBtn active' : 'segBtn'}
                onClick={() => setDiscoveryMode('songs')}
              >
                Songs
              </button>
            </div>
          </div>

          <div className="chartWrap" style={{ marginTop: 18 }}>
            <ResponsiveContainer width="100%" height={295}>
              <BarChart data={discoveryData} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="year"
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 11 }}
                  stroke="rgba(255,255,255,0.12)"
                />
                <YAxis
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 11 }}
                  stroke="rgba(255,255,255,0.12)"
                  width={48}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  labelStyle={{ color: '#4ade80', fontWeight: 700, marginBottom: 4 }}
                  formatter={(value, name) => [
                    Number(value).toLocaleString(),
                    name === 'newCount'
                      ? `New ${discoveryMode === 'artists' ? 'Artists' : 'Songs'}`
                      : `Returning ${discoveryMode === 'artists' ? 'Artists' : 'Songs'}`,
                  ]}
                />
                <Bar dataKey="newCount" stackId="d" fill="#1ed760" radius={[0, 0, 0, 0]} />
                <Bar dataKey="returningCount" stackId="d" fill="#a855f7" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="legendRow">
            <span className="legendItem">
              <span className="legendDot" style={{ background: '#1ed760' }} />
              New {discoveryMode === 'artists' ? 'Artists' : 'Songs'}
            </span>
            <span className="legendItem">
              <span className="legendDot" style={{ background: '#a855f7' }} />
              Returning from Prior Years
            </span>
          </div>
        </section>
      </div>

      {/* Musical Eras Grid */}
      <section className="gridCard">
        <div className="gridCardHeader">
          <div>
            <div className="gridTitle">Your Musical Eras by Calendar Year</div>
            <div className="gridSubtitle">
              Click any year to jump straight to its full Rankings breakdown
            </div>
          </div>
        </div>

        <div className="erasGrid">
          {[...summary.yearlyTrends].reverse().map((yt) => {
            const hrs = Math.round(yt.msPlayed / 3_600_000)
            const art = isDemo
              ? getDemoArtworkForEntity('albums', yt.topAlbum, yt.topAlbumArtist)
              : null
            return (
              <div key={yt.year} className="eraCard">
                <div className="eraTopRow">
                  <span className="eraYearBadge">{yt.year}</span>
                  <span className="eraStatsPill">
                    {hrs.toLocaleString()} hrs · {yt.playCount.toLocaleString()} streams
                  </span>
                </div>

                <div className="eraBody">
                  {art && (
                    <img
                      src={art.url}
                      alt={`${yt.topAlbum} cover`}
                      className="eraCoverImg"
                      onError={(e) => applyFallbackImageOnError(e.currentTarget, art.fallbackUrl)}
                    />
                  )}
                  <div className="eraDetails">
                    <div className="eraLine">
                      <span className="eraRole">#1 Artist</span>
                      <strong className="eraValue">{yt.topArtist}</strong>
                    </div>
                    <div className="eraLine">
                      <span className="eraRole">#1 Song</span>
                      <span className="eraValue">
                        {yt.topSong}
                        {yt.topSongArtist ? ` — ${yt.topSongArtist}` : ''}
                      </span>
                    </div>
                    <div className="eraLine">
                      <span className="eraRole">#1 Album</span>
                      <span className="eraValue">{yt.topAlbum}</span>
                    </div>
                  </div>
                </div>

                <div className="eraFooter">
                  <span className="eraMetaText">
                    {yt.uniqueArtists.toLocaleString()} artists · {yt.activeDays} active days
                  </span>
                  <button
                    type="button"
                    className="eraExploreBtn"
                    onClick={() => onExploreYear(yt.year)}
                  >
                    Explore {yt.year} →
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
