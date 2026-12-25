// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { describe, expect, it } from 'vitest'
import { computeBrandPillLayout } from './mashupImageExporter'

describe('computeBrandPillLayout', () => {
  it('centers logo, dot, and signature symmetrically inside the pill', () => {
    const layout = computeBrandPillLayout({
      rightEdgeX: 1728,
      pillY: 64,
      pillH: 66,
      logoSize: { w: 2387, h: 965 },
      sigSize: { w: 381, h: 244 },
    })

    expect(layout).not.toBeNull()
    if (!layout || !layout.logo || !layout.dot || !layout.sig) return

    // Right edge alignment
    expect(layout.pillX + layout.pillW).toBe(1728)

    // Symmetric horizontal outer padding
    const leftMargin = layout.logo.x - layout.pillX
    const rightMargin = layout.pillX + layout.pillW - (layout.sig.x + layout.sig.w)
    expect(leftMargin).toBe(rightMargin)
    expect(leftMargin).toBe(30)

    // Symmetric gaps around the separator dot
    const leftGap = layout.dot.cx - layout.dot.r - (layout.logo.x + layout.logo.w)
    const rightGap = layout.sig.x - (layout.dot.cx + layout.dot.r)
    expect(leftGap).toBe(rightGap)
    expect(leftGap).toBe(18)

    // Vertical centering of all three elements
    const pillCy = layout.pillY + layout.pillH / 2
    expect(layout.logo.y + layout.logo.h / 2).toBe(pillCy)
    expect(layout.dot.cy).toBe(pillCy)
    expect(layout.sig.y + layout.sig.h / 2).toBe(pillCy)
  })

  it('centers single logo without dot and keeps symmetric margins', () => {
    const layout = computeBrandPillLayout({
      rightEdgeX: 1728,
      pillY: 64,
      pillH: 66,
      logoSize: { w: 2387, h: 965 },
      sigSize: null,
    })

    expect(layout).not.toBeNull()
    if (!layout || !layout.logo) return

    expect(layout.dot).toBeNull()
    expect(layout.sig).toBeNull()
    expect(layout.pillX + layout.pillW).toBe(1728)
    const leftMargin = layout.logo.x - layout.pillX
    const rightMargin = layout.pillX + layout.pillW - (layout.logo.x + layout.logo.w)
    expect(leftMargin).toBe(rightMargin)
    expect(leftMargin).toBe(30)
  })

  it('centers single signature without dot and keeps symmetric margins', () => {
    const layout = computeBrandPillLayout({
      rightEdgeX: 1728,
      pillY: 64,
      pillH: 66,
      logoSize: null,
      sigSize: { w: 381, h: 244 },
    })

    expect(layout).not.toBeNull()
    if (!layout || !layout.sig) return

    expect(layout.logo).toBeNull()
    expect(layout.dot).toBeNull()
    expect(layout.pillX + layout.pillW).toBe(1728)
    const leftMargin = layout.sig.x - layout.pillX
    const rightMargin = layout.pillX + layout.pillW - (layout.sig.x + layout.sig.w)
    expect(leftMargin).toBe(rightMargin)
    expect(leftMargin).toBe(30)
  })

  it('returns null when neither asset has positive dimensions', () => {
    expect(
      computeBrandPillLayout({
        rightEdgeX: 1728,
        pillY: 64,
        pillH: 66,
        logoSize: null,
        sigSize: null,
      }),
    ).toBeNull()

    expect(
      computeBrandPillLayout({
        rightEdgeX: 1728,
        pillY: 64,
        pillH: 66,
        logoSize: { w: 0, h: 100 },
        sigSize: { w: 100, h: 0 },
      }),
    ).toBeNull()
  })
})
