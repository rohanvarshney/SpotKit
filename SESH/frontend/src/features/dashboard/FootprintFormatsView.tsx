// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { PlatformCategory, SummaryResult } from '../../lib/spotify/types'

type Props = {
  summary: SummaryResult
}

const PLATFORM_COLORS: Record<PlatformCategory, string> = {
  ios: '#1ed760',
  macos: '#38bdf8',
  smart_speaker: '#a855f7',
  tv_console: '#f59e0b',
  web: '#f472b6',
  windows: '#60a5fa',
  android: '#34d399',
  linux: '#fb923c',
  other: '#94a3b8',
}

const PLATFORM_NAMES: Record<PlatformCategory, string> = {
  ios: 'iOS / iPadOS',
  macos: 'macOS',
  smart_speaker: 'Smart Speakers',
  tv_console: 'TV & Consoles',
  web: 'Web Player',
  windows: 'Windows',
  android: 'Android',
  linux: 'Linux',
  other: 'Other',
}

const TOOLTIP_STYLE = {
  background: '#161622',
  border: '1px solid rgba(255,255,255,0.16)',
  borderRadius: 12,
  color: 'rgba(255,255,255,0.94)',
  boxShadow: '0 12px 28px rgba(0,0,0,0.6)',
  fontSize: 12,
}

function countryFlagEmoji(code: string): string {
  if (!code || code === 'ZZ' || code.length !== 2) return '🌐'
  const cp = [...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)
  return String.fromCodePoint(...cp)
}

export function FootprintFormatsView({ summary }: Props) {
  const { platforms, platformTrends, countries, nonMusic } = summary
  const activePlatformCategories = platforms.slice(0, 6).map((p) => p.category)

  return (
    <div className="dashStack">
      {/* Platform Evolution + All-Time Breakdown */}
      <div className="grid">
        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">Platform Evolution Over Time</div>
              <div className="gridSubtitle">Hours listened per year by device category</div>
            </div>
          </div>
          <div className="chartWrap">
            <ResponsiveContainer width="100%" height={270}>
              <BarChart data={platformTrends} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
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
                  formatter={(value, name) => [
                    `${Number(value).toLocaleString()} hrs`,
                    PLATFORM_NAMES[name as PlatformCategory] ?? String(name),
                  ]}
                />
                {activePlatformCategories.map((cat) => (
                  <Bar
                    key={cat}
                    dataKey={cat}
                    stackId="plat"
                    fill={PLATFORM_COLORS[cat]}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="legendRow">
            {activePlatformCategories.map((cat) => (
              <span key={cat} className="legendItem">
                <span className="legendDot" style={{ background: PLATFORM_COLORS[cat] }} />
                {PLATFORM_NAMES[cat]}
              </span>
            ))}
          </div>
        </section>

        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">Devices &amp; Platforms</div>
              <div className="gridSubtitle">{platforms.length} platform categories detected</div>
            </div>
          </div>
          <div className="platformList">
            {platforms.map((p) => {
              const pct = Math.round(p.share * 100)
              const hrs = Math.round(p.msPlayed / 3_600_000)
              return (
                <div key={p.category} className="platformItem">
                  <div className="platformTop">
                    <span className="platformName">
                      <span
                        className="legendDot"
                        style={{ background: PLATFORM_COLORS[p.category] }}
                      />
                      <strong>{p.label}</strong>
                    </span>
                    <span className="cellMetric">
                      {hrs.toLocaleString()} hrs ({pct}%)
                    </span>
                  </div>
                  <div className="dnaMeterTrack">
                    <div
                      className="dnaMeterFill"
                      style={{
                        width: `${Math.max(2, pct)}%`,
                        background: PLATFORM_COLORS[p.category],
                      }}
                    />
                  </div>
                  {p.topDevices.length > 0 && (
                    <div className="platformRawSub">
                      {p.topDevices.map((d) => d.name).join(' · ')}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* Global Listening Footprint + Content Formats */}
      <div className="grid">
        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">Global Listening Footprint</div>
              <div className="gridSubtitle">
                Countries &amp; regions recorded in <code>conn_country</code>
              </div>
            </div>
          </div>
          <div className="countryList">
            {countries.map((c) => {
              const hrs = (c.msPlayed / 3_600_000).toFixed(1)
              const pct = (c.share * 100).toFixed(1)
              const span =
                c.firstYear === c.lastYear ? c.firstYear : `${c.firstYear}–${c.lastYear}`
              return (
                <div key={c.code} className="countryRow">
                  <div className="countryMain">
                    <span className="countryFlag" aria-hidden="true">
                      {countryFlagEmoji(c.code)}
                    </span>
                    <div>
                      <div className="cellTitle">
                        {c.name} <span className="cellSub">({c.code})</span>
                      </div>
                      <div className="cellSub">
                        Active {span} · {c.playCount.toLocaleString()} streams
                      </div>
                    </div>
                  </div>
                  <div className="countryRight">
                    <div className="cellMetric">{hrs} hrs</div>
                    <div className="cellSub">{pct}%</div>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">Content Formats &amp; Podcasts</div>
              <div className="gridSubtitle">
                Music vs. Podcasts, Audiobooks &amp; Video streams in your archive
              </div>
            </div>
          </div>

          <div className="formatMiniGrid">
            <div className="formatBox">
              <div className="formatVal">
                {Math.round(summary.totalMusicMsPlayed / 3_600_000).toLocaleString()} hrs
              </div>
              <div className="formatLabel">
                🎵 Music ({summary.totalMusicPlays.toLocaleString()})
              </div>
            </div>
            <div className="formatBox">
              <div className="formatVal">
                {(nonMusic.podcastMsPlayed / 3_600_000).toFixed(1)} hrs
              </div>
              <div className="formatLabel">
                🎙️ Podcasts ({nonMusic.podcastPlays.toLocaleString()})
              </div>
            </div>
            <div className="formatBox">
              <div className="formatVal">
                {(nonMusic.audiobookMsPlayed / 3_600_000).toFixed(1)} hrs
              </div>
              <div className="formatLabel">
                📚 Audiobooks ({nonMusic.audiobookPlays.toLocaleString()})
              </div>
            </div>
            <div className="formatBox">
              <div className="formatVal">
                {(nonMusic.videoMsPlayed / 60_000).toFixed(0)} min
              </div>
              <div className="formatLabel">
                🎬 Video ({nonMusic.videoPlays.toLocaleString()})
              </div>
            </div>
          </div>

          {nonMusic.topPodcastShows.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div className="reasonsHeading">Top Podcast Shows</div>
              <div className="loyaltyList">
                {nonMusic.topPodcastShows.map((show) => (
                  <div key={show.name} className="loyaltyRow">
                    <div className="cellTitle">{show.name}</div>
                    <div className="loyaltyMeta">
                      <span className="cellMetric">
                        {(show.msPlayed / 3_600_000).toFixed(1)} hrs
                      </span>
                      <span className="cellMetric muted">{show.playCount} eps</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
