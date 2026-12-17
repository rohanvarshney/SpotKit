// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import {
  getCompatibleCamelotKeys,
  parseCamelotCode,
} from '../lib/camelotEngine'
import type { AnalyzedTrack, CamelotCode } from '../types/spotify'

interface CamelotWheelSvgProps {
  trackA: AnalyzedTrack
  trackB: AnalyzedTrack
}

const CX = 160
const CY = 160
const OUTER_R = 148
const MID_R = 100
const INNER_R = 52
const SLICE_DEG = 30

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  }
}

function describeRingSlice(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startDeg: number,
  endDeg: number,
): string {
  const p1 = polarToCartesian(cx, cy, rOut, startDeg)
  const p2 = polarToCartesian(cx, cy, rOut, endDeg)
  const p3 = polarToCartesian(cx, cy, rIn, endDeg)
  const p4 = polarToCartesian(cx, cy, rIn, startDeg)
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOut} ${rOut} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rIn} ${rIn} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ')
}

function cellCenterPoint(num: number, letter: 'A' | 'B') {
  const idx = num % 12
  const angleDeg = idx * SLICE_DEG
  const r = letter === 'B' ? (OUTER_R + MID_R) / 2 : (MID_R + INNER_R) / 2
  return polarToCartesian(CX, CY, r, angleDeg)
}

export function CamelotWheelSvg({ trackA, trackB }: CamelotWheelSvgProps) {
  const camA = parseCamelotCode(trackA.camelot)
  const camB = parseCamelotCode(trackB.camelot)
  const sameCell = trackA.camelot === trackB.camelot

  const compat = getCompatibleCamelotKeys(trackA.camelot)
  const compatSet = new Set<CamelotCode>([
    compat.relative,
    compat.fifthUp,
    compat.fifthDown,
  ])

  const posA = cellCenterPoint(camA.num, camA.letter)
  const posB = cellCenterPoint(camB.num, camB.letter)

  const slices: Array<{
    code: CamelotCode
    num: number
    letter: 'A' | 'B'
    path: string
    labelPos: { x: number; y: number }
    isA: boolean
    isB: boolean
    isCompat: boolean
  }> = []

  for (let num = 1; num <= 12; num += 1) {
    const idx = num % 12
    const startDeg = idx * SLICE_DEG - SLICE_DEG / 2
    const endDeg = startDeg + SLICE_DEG

    for (const letter of ['B', 'A'] as const) {
      const code = `${num}${letter}` as CamelotCode
      const rIn = letter === 'B' ? MID_R : INNER_R
      const rOut = letter === 'B' ? OUTER_R : MID_R
      slices.push({
        code,
        num,
        letter,
        path: describeRingSlice(CX, CY, rIn, rOut, startDeg, endDeg),
        labelPos: cellCenterPoint(num, letter),
        isA: camA.num === num && camA.letter === letter,
        isB: camB.num === num && camB.letter === letter,
        isCompat: compatSet.has(code),
      })
    }
  }

  return (
    <svg
      viewBox="0 0 320 320"
      className="camelotWheelSvg"
      role="img"
      aria-label={`Camelot Wheel showing ${trackA.camelot} and ${trackB.camelot}`}
    >
      <defs>
        <linearGradient id="mashupChordGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#c084fc" />
        </linearGradient>
      </defs>

      {slices.map((s) => {
        let fill =
          s.letter === 'B'
            ? 'rgba(255, 255, 255, 0.045)'
            : 'rgba(255, 255, 255, 0.025)'
        let stroke = 'rgba(255, 255, 255, 0.14)'
        let strokeWidth = 1

        if (s.isA && s.isB) {
          fill = 'rgba(74, 222, 128, 0.34)'
          stroke = '#4ade80'
          strokeWidth = 2
        } else if (s.isA) {
          fill = 'rgba(56, 189, 248, 0.34)'
          stroke = '#38bdf8'
          strokeWidth = 2
        } else if (s.isB) {
          fill = 'rgba(192, 132, 252, 0.36)'
          stroke = '#c084fc'
          strokeWidth = 2
        } else if (s.isCompat) {
          fill = 'rgba(56, 189, 248, 0.1)'
          stroke = 'rgba(56, 189, 248, 0.32)'
        }

        const isHighlighted = s.isA || s.isB

        return (
          <g key={s.code}>
            <path
              d={s.path}
              fill={fill}
              stroke={stroke}
              strokeWidth={strokeWidth}
            />
            <text
              x={s.labelPos.x}
              y={s.labelPos.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={isHighlighted ? 11.5 : 10}
              fontWeight={isHighlighted ? 800 : 600}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
              fill={
                isHighlighted
                  ? '#ffffff'
                  : s.isCompat
                    ? '#bae6fd'
                    : 'rgba(255, 255, 255, 0.6)'
              }
            >
              {s.code}
            </text>
          </g>
        )
      })}

      {!sameCell && (
        <path
          d={`M ${posA.x.toFixed(2)} ${posA.y.toFixed(2)} Q ${CX} ${CY} ${posB.x.toFixed(2)} ${posB.y.toFixed(2)}`}
          fill="none"
          stroke="url(#mashupChordGrad)"
          strokeWidth={3.2}
          strokeLinecap="round"
        />
      )}

      <circle
        cx={CX}
        cy={CY}
        r={INNER_R - 6}
        fill="#0d0e17"
        stroke={sameCell ? '#4ade80' : 'rgba(255, 255, 255, 0.22)'}
        strokeWidth={2}
      />
      <text
        x={CX}
        y={CY - 7}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={10}
        fontWeight={700}
        fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
        fill="rgba(255, 255, 255, 0.58)"
      >
        {sameCell ? 'KEY LOCK' : 'BRIDGE'}
      </text>
      <text
        x={CX}
        y={CY + 9}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={13}
        fontWeight={800}
        fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
        fill="#ffffff"
      >
        {sameCell ? trackA.camelot : `${trackA.camelot} × ${trackB.camelot}`}
      </text>
    </svg>
  )
}
