// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import type { TopEntity } from '../../lib/spotify/types'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

type Props = {
  items: TopEntity[]
  topN: number
}

type ChartRow = {
  key: string
  label: string
  hours: number
  minutes: number
  playCount: number
  completionPct: number
}

function toRows(items: TopEntity[], topN: number): ChartRow[] {
  return items.slice(0, topN).map((it) => ({
    key: it.key,
    label: it.label.length > 34 ? `${it.label.slice(0, 34)}…` : it.label,
    hours: Number((it.msPlayed / 3_600_000).toFixed(2)),
    minutes: Math.round(it.msPlayed / 60_000),
    playCount: it.playCount,
    completionPct:
      it.playCount > 0 ? Math.round((it.completedCount / it.playCount) * 100) : 0,
  }))
}

export function TopEntitiesChart({ items, topN }: Props) {
  const rows = toRows(items, topN)
  const useHours = (rows[0]?.hours ?? 0) >= 2
  const data = [...rows].reverse()
  const chartHeight = Math.max(320, Math.min(480, data.length * 28 + 40))

  return (
    <div className="chartWrap">
      <ResponsiveContainer width="100%" height={chartHeight}>
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 6, right: 18, bottom: 6, left: 8 }}
        >
          <CartesianGrid stroke="rgba(255,255,255,0.06)" horizontal={false} />
          <XAxis
            type="number"
            tick={{ fill: 'rgba(255,255,255,0.62)', fontSize: 12 }}
            stroke="rgba(255,255,255,0.12)"
            unit={useHours ? 'h' : 'm'}
          />
          <YAxis
            type="category"
            dataKey="label"
            width={195}
            tick={{ fill: 'rgba(255,255,255,0.82)', fontSize: 12 }}
            stroke="rgba(255,255,255,0.12)"
          />
          <Tooltip
            cursor={{ fill: 'rgba(255,255,255,0.04)' }}
            contentStyle={{
              background: '#161622',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: 12,
              color: 'rgba(255,255,255,0.94)',
              boxShadow: '0 12px 28px rgba(0,0,0,0.6)',
              fontSize: 12,
            }}
            labelStyle={{ color: '#4ade80', fontWeight: 700, marginBottom: 4 }}
            formatter={(_value, _name, item) => {
              const p = item?.payload as ChartRow | undefined
              if (!p) return ['—', 'Listening Time']
              const timeStr = useHours
                ? `${p.hours.toFixed(1)} hrs`
                : `${p.minutes.toLocaleString()} min`
              return [
                `${timeStr} · ${p.playCount.toLocaleString()} streams · ${p.completionPct}% completed`,
                'Breakdown',
              ]
            }}
          />
          <Bar
            dataKey={useHours ? 'hours' : 'minutes'}
            fill="#1ed760"
            radius={[0, 8, 8, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
