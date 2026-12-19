// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { InfoTooltip } from '../../components/InfoTooltip'
import type { SummaryResult } from '../../lib/spotify/types'

type Props = {
  summary: SummaryResult
}

const TOOLTIP_STYLE = {
  background: '#161622',
  border: '1px solid rgba(255,255,255,0.16)',
  borderRadius: 12,
  color: 'rgba(255,255,255,0.94)',
  boxShadow: '0 12px 28px rgba(0,0,0,0.6)',
  fontSize: 12,
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function fmtShortHour(hour: number): string {
  if (hour === 0) return '12a'
  if (hour < 12) return `${hour}a`
  if (hour === 12) return '12p'
  return `${hour - 12}p`
}

function fmtDateFriendly(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function fmtDurationHoursMin(ms: number): string {
  const totalMin = Math.round(ms / 60_000)
  const hrs = Math.floor(totalMin / 60)
  const remMin = totalMin % 60
  if (hrs > 0) return `${hrs}h ${remMin}m`
  return `${remMin}m`
}

export function HabitsRhythmView({ summary }: Props) {
  const { habits } = summary
  const [hoveredCell, setHoveredCell] = useState<{
    day: number
    hour: number
    msPlayed: number
    playCount: number
  } | null>(null)

  const hourlyData = useMemo(
    () =>
      habits.byHour.map((b) => ({
        hour: b.hour,
        label: b.label,
        shortLabel: b.hour % 3 === 0 ? fmtShortHour(b.hour) : '',
        hours: Number((b.msPlayed / 3_600_000).toFixed(1)),
        streams: b.playCount,
      })),
    [habits.byHour],
  )

  const weekdayData = useMemo(
    () =>
      habits.byWeekday.map((b) => ({
        day: b.day,
        label: b.shortLabel,
        fullLabel: b.label,
        hours: Number((b.msPlayed / 3_600_000).toFixed(1)),
        streams: b.playCount,
      })),
    [habits.byWeekday],
  )

  const maxHeatmapMs = useMemo(() => {
    let max = 1
    for (const row of habits.heatmap) {
      for (const cell of row) {
        if (cell.msPlayed > max) max = cell.msPlayed
      }
    }
    return max
  }, [habits.heatmap])

  const habitTrendData = useMemo(
    () =>
      summary.yearlyTrends.map((yt) => ({
        year: yt.year,
        skipPct: Number((yt.skipRate * 100).toFixed(1)),
        shufflePct: Number((yt.shuffleRate * 100).toFixed(1)),
        completionPct: Number((yt.completionRate * 100).toFixed(1)),
      })),
    [summary.yearlyTrends],
  )

  const totalDaySplit = Math.max(1, habits.weekdayMs + habits.weekendMs)
  const weekdayPct = Math.round((habits.weekdayMs / totalDaySplit) * 100)
  const weekendPct = 100 - weekdayPct

  return (
    <div className="dashStack">
      {/* Records & Milestones Strip */}
      <div className="recordsGrid">
        <div className="recordCard">
          <div className="recordBadge">🔥 LONGEST STREAK</div>
          <div className="recordValue">
            {habits.longestStreak ? `${habits.longestStreak.days} days` : '—'}
          </div>
          <div className="recordSub">
            {habits.longestStreak
              ? `${fmtDateFriendly(habits.longestStreak.startDate)} – ${fmtDateFriendly(habits.longestStreak.endDate)}`
              : 'No streak data'}
          </div>
        </div>

        <div className="recordCard">
          <div className="recordBadge">⚡ BIGGEST LISTENING DAY</div>
          <div className="recordValue">
            {habits.peakDay ? fmtDurationHoursMin(habits.peakDay.msPlayed) : '—'}
          </div>
          <div className="recordSub">
            {habits.peakDay
              ? `${fmtDateFriendly(habits.peakDay.date)} · ${habits.peakDay.playCount} streams · Top: ${habits.peakDay.topArtist}`
              : '—'}
          </div>
        </div>

        <div className="recordCard">
          <div className="recordBadge">🎧 LONGEST SESSION</div>
          <div className="recordValue">
            {habits.longestSession
              ? fmtDurationHoursMin(habits.longestSession.durationMs)
              : '—'}
          </div>
          <div className="recordSub">
            {habits.longestSession
              ? `${habits.longestSession.playCount} tracks · ${new Date(habits.longestSession.startTsMs).toLocaleDateString()} · Top: ${habits.longestSession.topArtist}`
              : '—'}
          </div>
        </div>

        <div className="recordCard">
          <div className="recordBadge">📅 ACTIVE DAYS RATIO</div>
          <div className="recordValue">
            {habits.totalSpanDays > 0
              ? `${Math.round((habits.activeDays / habits.totalSpanDays) * 100)}%`
              : '—'}
          </div>
          <div className="recordSub">
            {habits.activeDays.toLocaleString()} active days out of{' '}
            {habits.totalSpanDays.toLocaleString()}
          </div>
        </div>
      </div>

      {/* 24-Hour Clock + Day of Week */}
      <div className="grid">
        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">
                24-Hour Listening Clock
                <InfoTooltip
                  title="Chronotype & Peak Hour"
                  body={habits.chronotype.description}
                />
              </div>
              <div className="gridSubtitle">
                Chronotype: <strong style={{ color: '#4ade80' }}>{habits.chronotype.label}</strong> (Peak {habits.chronotype.peakHourLabel})
              </div>
            </div>
          </div>
          <div className="chartWrap">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={hourlyData} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="hour"
                  tickFormatter={fmtShortHour}
                  interval={2}
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 11 }}
                  stroke="rgba(255,255,255,0.12)"
                />
                <YAxis
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 11 }}
                  stroke="rgba(255,255,255,0.12)"
                  width={42}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  labelStyle={{ color: '#4ade80', fontWeight: 700, marginBottom: 4 }}
                  labelFormatter={(h) => habits.byHour[Number(h)]?.label ?? String(h)}
                  formatter={(value, _name, item) => {
                    const s = (item?.payload as { streams?: number } | undefined)?.streams ?? 0
                    return [`${Number(value).toFixed(1)} hrs (${s.toLocaleString()} streams)`, 'Volume']
                  }}
                />
                <Bar dataKey="hours" radius={[4, 4, 0, 0]}>
                  {hourlyData.map((entry) => (
                    <Cell
                      key={entry.hour}
                      fill={
                        entry.hour === habits.chronotype.peakHour
                          ? '#1ed760'
                          : 'rgba(30, 215, 96, 0.52)'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">Day-of-Week Rhythm</div>
              <div className="gridSubtitle">
                Weekdays {weekdayPct}% · Weekends {weekendPct}%
              </div>
            </div>
          </div>
          <div className="chartWrap">
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={weekdayData} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'rgba(255,255,255,0.72)', fontSize: 12 }}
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
                  labelFormatter={(_l, items) =>
                    (items?.[0]?.payload as { fullLabel?: string } | undefined)?.fullLabel ?? ''
                  }
                  formatter={(value, _name, item) => {
                    const s = (item?.payload as { streams?: number } | undefined)?.streams ?? 0
                    return [`${Number(value).toFixed(1)} hrs (${s.toLocaleString()} streams)`, 'Volume']
                  }}
                />
                <Bar dataKey="hours" radius={[6, 6, 0, 0]}>
                  {weekdayData.map((entry) => (
                    <Cell
                      key={entry.day}
                      fill={entry.day >= 5 ? '#a855f7' : '#1ed760'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* 7x24 Weekly Heatmap */}
      <section className="gridCard">
        <div className="gridCardHeader" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div className="gridTitle">
              Weekly Listening Heatmap (7 Days × 24 Hours)
              <InfoTooltip
                title="Circadian Intensity Grid"
                body="Each cell shows your cumulative listening hours for that specific day of the week and hour of the day. Hover any cell for exact totals."
              />
            </div>
            <div className="gridSubtitle">
              {hoveredCell
                ? `${WEEKDAY_SHORT[hoveredCell.day]} · ${habits.byHour[hoveredCell.hour]?.label}: ${(hoveredCell.msPlayed / 3_600_000).toFixed(1)} hrs (${hoveredCell.playCount.toLocaleString()} streams)`
                : 'Hover any cell to inspect day & hour listening totals'}
            </div>
          </div>
          <div className="heatmapLegend">
            <span>Less</span>
            <span className="heatSwatch" style={{ background: 'rgba(255,255,255,0.05)' }} />
            <span className="heatSwatch" style={{ background: 'rgba(30,215,96,0.25)' }} />
            <span className="heatSwatch" style={{ background: 'rgba(30,215,96,0.55)' }} />
            <span className="heatSwatch" style={{ background: 'rgba(30,215,96,0.85)' }} />
            <span className="heatSwatch" style={{ background: '#1ed760' }} />
            <span>More</span>
          </div>
        </div>

        <div className="heatmapScroll">
          <div className="heatmapGrid">
            <div className="heatmapCorner" />
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="heatmapHourLabel">
                {h % 3 === 0 ? fmtShortHour(h) : ''}
              </div>
            ))}

            {habits.heatmap.map((row, dayIdx) => (
              <div key={dayIdx} className="heatmapRow">
                <div className="heatmapDayLabel">{WEEKDAY_SHORT[dayIdx]}</div>
                {row.map((cell, hourIdx) => {
                  const intensity = cell.msPlayed / maxHeatmapMs
                  const bg =
                    cell.msPlayed === 0
                      ? 'rgba(255, 255, 255, 0.04)'
                      : `rgba(30, 215, 96, ${(0.14 + intensity * 0.86).toFixed(2)})`
                  return (
                    <div
                      key={hourIdx}
                      className="heatmapCell"
                      style={{ background: bg }}
                      title={`${WEEKDAY_SHORT[dayIdx]} ${habits.byHour[hourIdx]?.label}: ${(cell.msPlayed / 3_600_000).toFixed(1)} hrs (${cell.playCount} streams)`}
                      onMouseEnter={() =>
                        setHoveredCell({
                          day: dayIdx,
                          hour: hourIdx,
                          msPlayed: cell.msPlayed,
                          playCount: cell.playCount,
                        })
                      }
                      onMouseLeave={() => setHoveredCell(null)}
                    />
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Playback DNA & Habit Trends Over Time */}
      <div className="grid">
        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">Playback DNA &amp; Start/End Reasons</div>
              <div className="gridSubtitle">
                Avg stream length: {fmtDurationHoursMin(habits.avgPlayMs)} · Incognito:{' '}
                {habits.incognitoCount.toLocaleString()} plays
              </div>
            </div>
          </div>

          <div className="dnaMeters">
            {[
              { label: 'Shuffle Mode', pct: Math.round(habits.shuffleRate * 100), color: '#a855f7' },
              { label: 'Track Completion', pct: Math.round(habits.completionRate * 100), color: '#1ed760' },
              { label: 'Skip Rate', pct: Math.round(habits.skipRate * 100), color: '#f59e0b' },
              { label: 'Offline Listening', pct: Math.round(habits.offlineRate * 100), color: '#38bdf8' },
            ].map((m) => (
              <div key={m.label} className="dnaMeterItem">
                <div className="dnaMeterTop">
                  <span>{m.label}</span>
                  <strong>{m.pct}%</strong>
                </div>
                <div className="dnaMeterTrack">
                  <div
                    className="dnaMeterFill"
                    style={{ width: `${m.pct}%`, background: m.color }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="reasonsColumns">
            <div>
              <div className="reasonsHeading">How Tracks Start</div>
              {habits.startReasons.slice(0, 5).map((r) => (
                <div key={r.key} className="reasonRow">
                  <span>{r.label}</span>
                  <span className="cellMetric">{Math.round(r.share * 100)}%</span>
                </div>
              ))}
            </div>
            <div>
              <div className="reasonsHeading">How Tracks End</div>
              {habits.endReasons.slice(0, 5).map((r) => (
                <div key={r.key} className="reasonRow">
                  <span>{r.label}</span>
                  <span className="cellMetric">{Math.round(r.share * 100)}%</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">Habit Trends Over Time</div>
              <div className="gridSubtitle">
                Yearly % of streams completed, shuffled, and skipped
              </div>
            </div>
          </div>

          <div className="chartWrap">
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={habitTrendData} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="year"
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 11 }}
                  stroke="rgba(255,255,255,0.12)"
                />
                <YAxis
                  domain={[0, 100]}
                  unit="%"
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 11 }}
                  stroke="rgba(255,255,255,0.12)"
                  width={44}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  labelStyle={{ color: '#4ade80', fontWeight: 700, marginBottom: 4 }}
                  formatter={(value, name) => [
                    `${value}%`,
                    name === 'completionPct'
                      ? 'Completed'
                      : name === 'shufflePct'
                        ? 'Shuffled'
                        : 'Skipped',
                  ]}
                />
                <Line type="monotone" dataKey="completionPct" stroke="#1ed760" strokeWidth={2.2} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="shufflePct" stroke="#a855f7" strokeWidth={2.2} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="skipPct" stroke="#f59e0b" strokeWidth={2.2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="legendRow">
            <span className="legendItem">
              <span className="legendDot" style={{ background: '#1ed760' }} />
              Completion %
            </span>
            <span className="legendItem">
              <span className="legendDot" style={{ background: '#a855f7' }} />
              Shuffle %
            </span>
            <span className="legendItem">
              <span className="legendDot" style={{ background: '#f59e0b' }} />
              Skip %
            </span>
          </div>
        </section>
      </div>

      {/* Loyalty Highlights */}
      <div className="grid">
        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">💚 No-Skip Favorites</div>
              <div className="gridSubtitle">Lowest skip rate (min. 10 plays)</div>
            </div>
          </div>
          {habits.neverSkippedSongs.length === 0 ? (
            <p className="muted">Not enough tracks with 10+ plays yet.</p>
          ) : (
            <div className="loyaltyList">
              {habits.neverSkippedSongs.map((s) => (
                <div key={s.key} className="loyaltyRow">
                  <div className="entityTextStack">
                    <div className="cellTitle">{s.title}</div>
                    <div className="cellSub">{s.subtitle}</div>
                  </div>
                  <div className="loyaltyMeta">
                    <span className="loyaltyBadge good">
                      {Math.round(s.skipRate * 100)}% skip
                    </span>
                    <span className="cellMetric muted">{s.playCount} plays</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="gridCard">
          <div className="gridCardHeader">
            <div>
              <div className="gridTitle">⏭️ Most Skipped Tracks</div>
              <div className="gridSubtitle">Highest skip rate (min. 10 plays)</div>
            </div>
          </div>
          {habits.mostSkippedSongs.length === 0 ? (
            <p className="muted">No frequently skipped tracks found.</p>
          ) : (
            <div className="loyaltyList">
              {habits.mostSkippedSongs.map((s) => (
                <div key={s.key} className="loyaltyRow">
                  <div className="entityTextStack">
                    <div className="cellTitle">{s.title}</div>
                    <div className="cellSub">{s.subtitle}</div>
                  </div>
                  <div className="loyaltyMeta">
                    <span className="loyaltyBadge warn">
                      {Math.round(s.skipRate * 100)}% skip
                    </span>
                    <span className="cellMetric muted">{s.skipCount}/{s.playCount}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
