// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { parseCamelotCode } from './camelotEngine'
import { buildMashupFilename, type MashupAnalysis } from './mashupEngine'
import type { AnalyzedTrack, CohesionTier } from '../types/spotify'

export interface MashupImageExportOptions {
  analysis: MashupAnalysis
  brandLogoSrc: string
  signatureSrc: string
  isDemo?: boolean
}

export interface MashupImageExportResult {
  filename: string
  delivery: 'downloaded' | 'shared' | 'preview'
  previewUrl?: string
}

type DrawableAsset = HTMLImageElement | HTMLCanvasElement

const CANVAS_SIZE = 1800
const FONT_SANS =
  "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
const FONT_MONO =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

const DEMO_NON_CORS_HOST_SUFFIXES = [
  'mzstatic.com',
  'coverartarchive.org',
  'archive.org',
  'dzcdn.net',
]

function tierAccentColor(tier: CohesionTier): string {
  switch (tier) {
    case 'perfect':
      return '#4ade80'
    case 'great':
      return '#38bdf8'
    case 'good':
      return '#c084fc'
    case 'moderate':
      return '#fbbf24'
    case 'clash':
      return '#fb7185'
  }
}

function tierBadgeLabel(tier: CohesionTier): string {
  switch (tier) {
    case 'perfect':
      return 'PRIME LOCK'
    case 'great':
      return 'SMOOTH BLEND'
    case 'good':
      return 'COMPATIBLE'
    case 'moderate':
      return 'BRIDGE'
    case 'clash':
      return 'KEY JUMP'
  }
}

function getDrawableSize(asset: DrawableAsset): { w: number; h: number } {
  if (asset instanceof HTMLCanvasElement) {
    return { w: asset.width, h: asset.height }
  }
  return {
    w: asset.naturalWidth || asset.width,
    h: asset.naturalHeight || asset.height,
  }
}

function loadImageElement(
  src: string,
  useCors: boolean,
  timeoutMs = 4500,
): Promise<HTMLImageElement | null> {
  if (!src || typeof Image === 'undefined') {
    return Promise.resolve(null)
  }

  return new Promise((resolve) => {
    const img = new Image()
    let settled = false
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => {
            if (!settled) {
              settled = true
              resolve(null)
            }
          }, timeoutMs)
        : null

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return
      settled = true
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer)
      }
      resolve(result)
    }

    if (useCors && !src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => finish(img)
    img.onerror = () => finish(null)
    img.src = src
  })
}

async function loadImageSafe(
  src: string,
  timeoutMs = 4500,
): Promise<{ asset: DrawableAsset | null; revoke?: () => void }> {
  if (!src) return { asset: null }

  const direct = await loadImageElement(src, true, timeoutMs)
  if (direct) {
    return { asset: direct }
  }

  if (
    !src.startsWith('data:') &&
    !src.startsWith('blob:') &&
    typeof fetch === 'function' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    try {
      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null
      const abortTimer =
        controller && typeof window !== 'undefined'
          ? window.setTimeout(() => controller.abort(), timeoutMs)
          : null
      const res = await fetch(src, {
        mode: 'cors',
        cache: 'no-store',
        signal: controller?.signal,
      })
      if (abortTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(abortTimer)
      }
      if (res.ok) {
        const blob = await res.blob()
        const objUrl = URL.createObjectURL(blob)
        const blobImg = await loadImageElement(objUrl, false, timeoutMs)
        if (blobImg) {
          return {
            asset: blobImg,
            revoke: () => URL.revokeObjectURL(objUrl),
          }
        }
        URL.revokeObjectURL(objUrl)
      }
    } catch {
      // Fall through to SVG / canvas fallback
    }
  }

  return { asset: null }
}

function buildDemoCorsProxyUrl(src: string): string | null {
  if (!src) return null
  try {
    const parsed = new URL(src)
    if (parsed.protocol !== 'https:') return null
    const host = parsed.hostname.toLowerCase()
    const matchesKnownDemoHost = DEMO_NON_CORS_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`),
    )
    if (!matchesKnownDemoHost) return null
    return `https://wsrv.nl/?url=${encodeURIComponent(src)}&w=600&h=600&fit=cover&output=png`
  } catch {
    return null
  }
}

async function loadTrackCoverSafe(
  track: AnalyzedTrack,
  isDemo: boolean,
): Promise<{ asset: DrawableAsset | null; revoke?: () => void }> {
  const url = track.albumArtUrl ?? ''
  if (!isDemo) {
    const primary = await loadImageSafe(url)
    if (primary.asset) return primary
  } else {
    const proxyUrl = buildDemoCorsProxyUrl(url)
    const primary = await loadImageSafe(proxyUrl ?? url)
    if (primary.asset) return primary
    if (track.fallbackAlbumArtUrl) {
      const fallback = await loadImageSafe(track.fallbackAlbumArtUrl)
      if (fallback.asset) return fallback
    }
  }
  return { asset: null }
}

function processSignatureAsset(
  img: DrawableAsset | null,
  mode: 'invert-white-bg' | 'invert-alpha',
): DrawableAsset | null {
  if (!img || typeof document === 'undefined') return img
  try {
    const { w: rawW, h: rawH } = getDrawableSize(img)
    if (rawW <= 0 || rawH <= 0) return img
    const targetH = Math.min(rawH, 400)
    const targetW = Math.max(1, Math.round((rawW / rawH) * targetH))

    const off = document.createElement('canvas')
    off.width = targetW
    off.height = targetH
    const offCtx = off.getContext('2d')
    if (!offCtx) return img

    offCtx.imageSmoothingEnabled = true
    offCtx.imageSmoothingQuality = 'high'
    offCtx.drawImage(img, 0, 0, targetW, targetH)
    const imageData = offCtx.getImageData(0, 0, targetW, targetH)
    const data = imageData.data

    let minX = targetW
    let minY = targetH
    let maxX = -1
    let maxY = -1

    for (let y = 0; y < targetH; y += 1) {
      for (let x = 0; x < targetW; x += 1) {
        const i = (y * targetW + x) * 4
        const r = data[i]
        const g = data[i + 1]
        const b = data[i + 2]
        const a = data[i + 3]

        let outAlpha: number
        if (mode === 'invert-white-bg') {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b
          const dark = lum > 242 ? 0 : Math.max(0, 255 - lum)
          outAlpha = Math.round((dark / 255) * a * 0.92)
        } else {
          outAlpha = Math.round(a * 0.92)
        }

        data[i] = 255
        data[i + 1] = 255
        data[i + 2] = 255
        data[i + 3] = outAlpha

        if (outAlpha > 8) {
          if (x < minX) minX = x
          if (y < minY) minY = y
          if (x > maxX) maxX = x
          if (y > maxY) maxY = y
        }
      }
    }

    offCtx.putImageData(imageData, 0, 0)

    if (maxX >= minX && maxY >= minY) {
      const cropW = maxX - minX + 1
      const cropH = maxY - minY + 1
      const cropped = document.createElement('canvas')
      cropped.width = cropW
      cropped.height = cropH
      const croppedCtx = cropped.getContext('2d')
      if (croppedCtx) {
        croppedCtx.imageSmoothingEnabled = true
        croppedCtx.imageSmoothingQuality = 'high'
        croppedCtx.drawImage(off, minX, minY, cropW, cropH, 0, 0, cropW, cropH)
        return cropped
      }
    }

    return off
  } catch {
    return img
  }
}

/**
 * Downscales an image or canvas progressively in 2x steps to preserve thin
 * strokes before drawing at the final target size.
 */
function drawCrispAsset(
  ctx: CanvasRenderingContext2D,
  asset: DrawableAsset,
  x: number,
  y: number,
  dw: number,
  dh: number,
): void {
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  let current: DrawableAsset = asset
  let { w: curW, h: curH } = getDrawableSize(current)

  if (
    typeof document !== 'undefined' &&
    (curW > dw * 2 || curH > dh * 2)
  ) {
    while (curW > dw * 2 || curH > dh * 2) {
      const nextW = Math.max(dw, Math.ceil(curW / 2))
      const nextH = Math.max(dh, Math.ceil(curH / 2))
      if (nextW === curW && nextH === curH) break

      const stepCanvas = document.createElement('canvas')
      stepCanvas.width = nextW
      stepCanvas.height = nextH
      const stepCtx = stepCanvas.getContext('2d')
      if (!stepCtx) break

      stepCtx.imageSmoothingEnabled = true
      stepCtx.imageSmoothingQuality = 'high'
      stepCtx.drawImage(current, 0, 0, nextW, nextH)
      current = stepCanvas
      curW = nextW
      curH = nextH
    }
  }

  ctx.drawImage(current, x, y, dw, dh)
  ctx.restore()
}

export interface BrandPillLayout {
  pillX: number
  pillY: number
  pillW: number
  pillH: number
  logo: { x: number; y: number; w: number; h: number } | null
  dot: { cx: number; cy: number; r: number } | null
  sig: { x: number; y: number; w: number; h: number } | null
}

/**
 * Computes symmetric, centered geometry for the top-right brand + signature pill.
 */
export function computeBrandPillLayout(params: {
  rightEdgeX: number
  pillY: number
  pillH: number
  logoSize: { w: number; h: number } | null
  sigSize: { w: number; h: number } | null
}): BrandPillLayout | null {
  const { rightEdgeX, pillY, pillH, logoSize, sigSize } = params
  const logoH = 30
  const sigH = 38
  const padX = 30
  const gap = 18
  const dotR = 4
  const dotD = dotR * 2

  const logoW =
    logoSize && logoSize.w > 0 && logoSize.h > 0
      ? Math.max(1, Math.round((logoSize.w / logoSize.h) * logoH))
      : 0
  const sigW =
    sigSize && sigSize.w > 0 && sigSize.h > 0
      ? Math.max(1, Math.round((sigSize.w / sigSize.h) * sigH))
      : 0

  if (logoW === 0 && sigW === 0) return null

  const hasBoth = logoW > 0 && sigW > 0
  const contentW = hasBoth ? logoW + gap + dotD + gap + sigW : logoW + sigW
  const pillW = Math.round(padX * 2 + contentW)
  const pillX = rightEdgeX - pillW
  const pillCy = pillY + pillH / 2
  const startX = pillX + (pillW - contentW) / 2

  return {
    pillX,
    pillY,
    pillW,
    pillH,
    logo:
      logoW > 0
        ? { x: startX, y: pillCy - logoH / 2, w: logoW, h: logoH }
        : null,
    dot: hasBoth
      ? { cx: startX + logoW + gap + dotR, cy: pillCy, r: dotR }
      : null,
    sig:
      sigW > 0
        ? {
            x: hasBoth ? startX + logoW + gap + dotD + gap : startX,
            y: pillCy - sigH / 2,
            w: sigW,
            h: sigH,
          }
        : null,
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const lines: string[] = []
  let current = words[0]

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = words[i]
      if (lines.length === maxLines - 1) {
        for (let j = i + 1; j < words.length; j += 1) {
          const nextCand = `${current} ${words[j]}`
          if (ctx.measureText(`${nextCand}…`).width <= maxWidth) {
            current = nextCand
          } else {
            break
          }
        }
        if (i + 1 < words.length && !current.endsWith('…')) {
          while (
            current.length > 3 &&
            ctx.measureText(`${current}…`).width > maxWidth
          ) {
            current = current.slice(0, -1).trimEnd()
          }
          current = `${current}…`
        }
        lines.push(current)
        return lines
      }
    }
  }
  lines.push(current)
  return lines
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  border: string,
  fg: string,
  fontSize = 22,
  mono = true,
): number {
  ctx.save()
  ctx.font = `700 ${fontSize}px ${mono ? FONT_MONO : FONT_SANS}`
  const padX = 18
  const h = fontSize + 20
  const w = ctx.measureText(text).width + padX * 2
  roundRectPath(ctx, x, y, w, h, h / 2)
  ctx.fillStyle = bg
  ctx.fill()
  ctx.strokeStyle = border
  ctx.lineWidth = 1.5
  ctx.stroke()

  ctx.fillStyle = fg
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + padX, y + h / 2 + 1)
  ctx.restore()
  return w
}

function drawDeckCard(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number
    y: number
    w: number
    h: number
    label: string
    accent: string
    accentBg: string
    track: AnalyzedTrack
    cover: DrawableAsset | null
  },
): void {
  const { x, y, w, h, label, accent, accentBg, track, cover } = options

  ctx.save()
  roundRectPath(ctx, x, y, w, h, 30)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)'
  ctx.fill()
  ctx.strokeStyle = accent
  ctx.globalAlpha = 0.45
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.globalAlpha = 1

  // Top Deck Label
  drawPill(ctx, x + 28, y + 26, label, accentBg, accent, accent, 18, true)

  // Vinyl peeking behind cover
  const artSize = 280
  const artX = x + 32
  const artY = y + 92
  const vinylCx = artX + artSize - 10
  const vinylCy = artY + artSize / 2
  ctx.beginPath()
  ctx.arc(vinylCx, vinylCy, artSize * 0.45, 0, Math.PI * 2)
  ctx.fillStyle = '#09090d'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(vinylCx, vinylCy, artSize * 0.28, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(vinylCx, vinylCy, 24, 0, Math.PI * 2)
  ctx.fillStyle = accent
  ctx.fill()

  // Album Art
  ctx.save()
  roundRectPath(ctx, artX, artY, artSize, artSize, 22)
  ctx.clip()
  if (cover) {
    const { w: iw, h: ih } = getDrawableSize(cover)
    const scale = Math.max(artSize / iw, artSize / ih)
    const dw = iw * scale
    const dh = ih * scale
    ctx.drawImage(cover, artX + (artSize - dw) / 2, artY + (artSize - dh) / 2, dw, dh)
  } else {
    const grad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize)
    grad.addColorStop(0, accentBg)
    grad.addColorStop(1, '#18181f')
    ctx.fillStyle = grad
    ctx.fillRect(artX, artY, artSize, artSize)
    ctx.fillStyle = 'rgba(255,255,255,0.65)'
    ctx.font = `800 56px ${FONT_SANS}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('♫', artX + artSize / 2, artY + artSize / 2)
    ctx.textAlign = 'left'
  }
  ctx.restore()

  // Cover Border
  roundRectPath(ctx, artX, artY, artSize, artSize, 22)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.lineWidth = 2
  ctx.stroke()

  // Track Title & Artist
  const textX = x + 28
  const textMaxW = w - 56
  let cursorY = artY + artSize + 34

  ctx.fillStyle = '#ffffff'
  ctx.font = `800 32px ${FONT_SANS}`
  ctx.textBaseline = 'top'
  const titleLines = wrapLines(ctx, track.name, textMaxW, 2)
  for (const line of titleLines) {
    ctx.fillText(line, textX, cursorY)
    cursorY += 38
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)'
  ctx.font = `600 23px ${FONT_SANS}`
  const artistLines = wrapLines(ctx, track.artistNames, textMaxW, 1)
  if (artistLines[0]) {
    ctx.fillText(artistLines[0], textX, cursorY + 4)
  }

  // Metadata Pills at bottom of card
  const pillY = y + h - 68
  let pillX = x + 28
  const camText = `${track.camelot} • ${track.musicalKey}`
  pillX +=
    drawPill(
      ctx,
      pillX,
      pillY,
      camText,
      'rgba(56, 189, 248, 0.16)',
      'rgba(56, 189, 248, 0.45)',
      '#bae6fd',
      20,
      true,
    ) + 10
  pillX +=
    drawPill(
      ctx,
      pillX,
      pillY,
      `${track.bpm} BPM`,
      'rgba(168, 85, 247, 0.18)',
      'rgba(168, 85, 247, 0.45)',
      '#e9d5ff',
      20,
      true,
    ) + 10
  drawPill(
    ctx,
    pillX,
    pillY,
    `E ${Math.round(track.energy * 100)}%`,
    'rgba(255, 255, 255, 0.08)',
    'rgba(255, 255, 255, 0.18)',
    'rgba(255, 255, 255, 0.88)',
    20,
    true,
  )

  ctx.restore()
}

function drawCanvasCamelotWheel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  analysis: MashupAnalysis,
): void {
  const { trackA, trackB, cohesion } = analysis
  const camA = parseCamelotCode(trackA.camelot)
  const camB = parseCamelotCode(trackB.camelot)
  const sameCell = trackA.camelot === trackB.camelot

  const midR = outerR * 0.67
  const innerR = outerR * 0.34
  const sliceAngle = (Math.PI * 2) / 12

  const cellCenter = (num: number, letter: 'A' | 'B') => {
    const idx = num % 12
    const angle = idx * sliceAngle - Math.PI / 2
    const r = letter === 'B' ? (outerR + midR) / 2 : (midR + innerR) / 2
    return {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    }
  }

  for (let num = 1; num <= 12; num += 1) {
    const idx = num % 12
    const startA = idx * sliceAngle - Math.PI / 2 - sliceAngle / 2
    const endA = startA + sliceAngle

    for (const letter of ['B', 'A'] as const) {
      const rOut = letter === 'B' ? outerR : midR
      const rIn = letter === 'B' ? midR : innerR

      const isA = camA.num === num && camA.letter === letter
      const isB = camB.num === num && camB.letter === letter

      ctx.beginPath()
      ctx.arc(cx, cy, rOut, startA, endA)
      ctx.arc(cx, cy, rIn, endA, startA, true)
      ctx.closePath()

      if (isA && isB) {
        ctx.fillStyle = 'rgba(74, 222, 128, 0.36)'
        ctx.strokeStyle = '#4ade80'
        ctx.lineWidth = 3
      } else if (isA) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.36)'
        ctx.strokeStyle = '#38bdf8'
        ctx.lineWidth = 3
      } else if (isB) {
        ctx.fillStyle = 'rgba(192, 132, 252, 0.38)'
        ctx.strokeStyle = '#c084fc'
        ctx.lineWidth = 3
      } else {
        ctx.fillStyle =
          letter === 'B'
            ? 'rgba(255, 255, 255, 0.04)'
            : 'rgba(255, 255, 255, 0.025)'
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
        ctx.lineWidth = 1.2
      }

      ctx.fill()
      ctx.stroke()

      const pt = cellCenter(num, letter)
      ctx.fillStyle =
        isA || isB ? '#ffffff' : 'rgba(255, 255, 255, 0.62)'
      ctx.font = `${isA || isB ? '800' : '600'} 16px ${FONT_MONO}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(`${num}${letter}`, pt.x, pt.y)
    }
  }

  // Chord connector between Track A and Track B
  if (!sameCell) {
    const pA = cellCenter(camA.num, camA.letter)
    const pB = cellCenter(camB.num, camB.letter)
    ctx.save()
    const grad = ctx.createLinearGradient(pA.x, pA.y, pB.x, pB.y)
    grad.addColorStop(0, '#38bdf8')
    grad.addColorStop(1, '#c084fc')
    ctx.strokeStyle = grad
    ctx.lineWidth = 5
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(pA.x, pA.y)
    ctx.quadraticCurveTo(cx, cy, pB.x, pB.y)
    ctx.stroke()
    ctx.restore()
  }

  // Center Hub
  ctx.beginPath()
  ctx.arc(cx, cy, innerR - 8, 0, Math.PI * 2)
  ctx.fillStyle = '#0d0e17'
  ctx.fill()
  ctx.strokeStyle = tierAccentColor(cohesion.tier)
  ctx.lineWidth = 2.5
  ctx.stroke()

  ctx.fillStyle = '#ffffff'
  ctx.font = `800 22px ${FONT_MONO}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(
    sameCell ? trackA.camelot : `${trackA.camelot} × ${trackB.camelot}`,
    cx,
    cy,
  )
  ctx.textAlign = 'left'
}

export async function renderMashupCardCanvas(
  options: MashupImageExportOptions,
): Promise<HTMLCanvasElement> {
  const { analysis, brandLogoSrc, signatureSrc, isDemo = false } = options
  const { trackA, trackB, cohesion } = analysis

  const canvas = document.createElement('canvas')
  canvas.width = CANVAS_SIZE
  canvas.height = CANVAS_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable in this browser.')
  }

  const [coverARes, coverBRes, logoRes, sigRes] = await Promise.all([
    loadTrackCoverSafe(trackA, isDemo),
    loadTrackCoverSafe(trackB, isDemo),
    loadImageSafe(brandLogoSrc),
    loadImageSafe(signatureSrc),
  ])

  const revokers: Array<() => void> = []
  if (coverARes.revoke) revokers.push(coverARes.revoke)
  if (coverBRes.revoke) revokers.push(coverBRes.revoke)
  if (logoRes.revoke) revokers.push(logoRes.revoke)
  if (sigRes.revoke) revokers.push(sigRes.revoke)

  try {
    const tierColor = tierAccentColor(cohesion.tier)

    // Background
    ctx.fillStyle = '#090910'
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)

    const glowA = ctx.createRadialGradient(340, 420, 40, 340, 420, 680)
    glowA.addColorStop(0, 'rgba(56, 189, 248, 0.22)')
    glowA.addColorStop(1, 'transparent')
    ctx.fillStyle = glowA
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)

    const glowB = ctx.createRadialGradient(1460, 420, 40, 1460, 420, 680)
    glowB.addColorStop(0, 'rgba(168, 85, 247, 0.22)')
    glowB.addColorStop(1, 'transparent')
    ctx.fillStyle = glowB
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)

    const pad = 72

    // Header Bar
    ctx.fillStyle = '#38bdf8'
    ctx.font = `800 22px ${FONT_MONO}`
    ctx.textBaseline = 'top'
    ctx.fillText('SPOTKIT // MAKEASET', pad, 56)

    ctx.fillStyle = '#ffffff'
    ctx.font = `900 44px ${FONT_SANS}`
    ctx.fillText('Mashup Compatibility Card', pad, 90)

    // Joint Signature Pill (Top Right)
    const processedLogo = processSignatureAsset(logoRes.asset, 'invert-alpha')
    const processedSig = processSignatureAsset(
      sigRes.asset,
      'invert-white-bg',
    )
    const pillLayout = computeBrandPillLayout({
      rightEdgeX: CANVAS_SIZE - pad,
      pillY: 64,
      pillH: 66,
      logoSize: processedLogo ? getDrawableSize(processedLogo) : null,
      sigSize: processedSig ? getDrawableSize(processedSig) : null,
    })
    if (pillLayout) {
      roundRectPath(
        ctx,
        pillLayout.pillX,
        pillLayout.pillY,
        pillLayout.pillW,
        pillLayout.pillH,
        pillLayout.pillH / 2,
      )
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
      ctx.lineWidth = 1.5
      ctx.stroke()

      if (processedLogo && pillLayout.logo) {
        drawCrispAsset(
          ctx,
          processedLogo,
          pillLayout.logo.x,
          pillLayout.logo.y,
          pillLayout.logo.w,
          pillLayout.logo.h,
        )
      }
      if (pillLayout.dot) {
        ctx.beginPath()
        ctx.arc(
          pillLayout.dot.cx,
          pillLayout.dot.cy,
          pillLayout.dot.r,
          0,
          Math.PI * 2,
        )
        ctx.fillStyle = '#4ade80'
        ctx.fill()
      }
      if (processedSig && pillLayout.sig) {
        drawCrispAsset(
          ctx,
          processedSig,
          pillLayout.sig.x,
          pillLayout.sig.y,
          pillLayout.sig.w,
          pillLayout.sig.h,
        )
      }
    }

    // Dual Deck Stage
    const stageY = 176
    const deckW = 684
    const deckH = 590
    drawDeckCard(ctx, {
      x: pad,
      y: stageY,
      w: deckW,
      h: deckH,
      label: 'TRACK A',
      accent: '#38bdf8',
      accentBg: 'rgba(56, 189, 248, 0.14)',
      track: trackA,
      cover: coverARes.asset,
    })

    drawDeckCard(ctx, {
      x: CANVAS_SIZE - pad - deckW,
      y: stageY,
      w: deckW,
      h: deckH,
      label: 'TRACK B',
      accent: '#c084fc',
      accentBg: 'rgba(192, 132, 252, 0.16)',
      track: trackB,
      cover: coverBRes.asset,
    })

    // Center Compatibility Ring
    const ringCx = CANVAS_SIZE / 2
    const ringCy = stageY + deckH / 2 - 20
    const ringR = 104

    ctx.beginPath()
    ctx.arc(ringCx, ringCy, ringR + 18, 0, Math.PI * 2)
    ctx.fillStyle = '#0d0e17'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(ringCx, ringCy, ringR, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
    ctx.lineWidth = 14
    ctx.stroke()

    const sweep = (Math.max(4, cohesion.totalScore) / 100) * Math.PI * 2
    ctx.beginPath()
    ctx.arc(ringCx, ringCy, ringR, -Math.PI / 2, -Math.PI / 2 + sweep)
    ctx.strokeStyle = tierColor
    ctx.lineWidth = 14
    ctx.lineCap = 'round'
    ctx.stroke()

    ctx.fillStyle = '#ffffff'
    ctx.font = `900 54px ${FONT_MONO}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(`${cohesion.totalScore}%`, ringCx, ringCy - 10)

    ctx.fillStyle = tierColor
    ctx.font = `800 17px ${FONT_MONO}`
    ctx.fillText(tierBadgeLabel(cohesion.tier), ringCx, ringCy + 34)
    ctx.textAlign = 'left'

    // Target BPM pill below ring
    const syncText = `SYNC ${analysis.targetBpm} BPM`
    ctx.font = `800 18px ${FONT_MONO}`
    const syncW = ctx.measureText(syncText).width + 32
    drawPill(
      ctx,
      ringCx - syncW / 2,
      ringCy + ringR + 34,
      syncText,
      'rgba(255, 255, 255, 0.08)',
      'rgba(255, 255, 255, 0.2)',
      '#ffffff',
      18,
      true,
    )

    // Middle Row: Camelot Wheel + Score/Tempo Breakdown
    const midY = stageY + deckH + 34
    const midH = 490
    const leftCardW = 580
    const rightCardX = pad + leftCardW + 32
    const rightCardW = CANVAS_SIZE - pad - rightCardX

    // Left: Camelot Wheel Card
    roundRectPath(ctx, pad, midY, leftCardW, midH, 28)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.font = `800 18px ${FONT_MONO}`
    ctx.textBaseline = 'top'
    ctx.fillText('CAMELOT HARMONIC WHEEL', pad + 28, midY + 24)

    drawCanvasCamelotWheel(
      ctx,
      pad + leftCardW / 2,
      midY + 244,
      174,
      analysis,
    )

    ctx.fillStyle = '#bae6fd'
    ctx.font = `700 21px ${FONT_SANS}`
    ctx.textAlign = 'center'
    ctx.fillText(cohesion.harmonicLabel, pad + leftCardW / 2, midY + midH - 46)
    ctx.textAlign = 'left'

    // Right: Tempo Sync & Score Bars
    roundRectPath(ctx, rightCardX, midY, rightCardW, midH, 28)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.font = `800 18px ${FONT_MONO}`
    ctx.fillText('COMPATIBILITY & TEMPO SYNC', rightCardX + 32, midY + 24)

    ctx.fillStyle = '#ffffff'
    ctx.font = `800 32px ${FONT_SANS}`
    ctx.fillText(analysis.verdictTitle, rightCardX + 32, midY + 58)

    // Score Bars
    const bars = [
      {
        label: 'Harmonic Key Alignment',
        val: cohesion.harmonicScore,
        max: 50,
        color: '#38bdf8',
      },
      {
        label: 'BPM & Beatmatch Proximity',
        val: cohesion.bpmScore,
        max: 40,
        color: '#c084fc',
      },
      {
        label: 'Energy Flow Continuity',
        val: cohesion.energyScore,
        max: 10,
        color: '#4ade80',
      },
    ]

    let barY = midY + 122
    const barW = rightCardW - 64
    for (const bar of bars) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.font = `650 22px ${FONT_SANS}`
      ctx.fillText(bar.label, rightCardX + 32, barY)

      ctx.fillStyle = bar.color
      ctx.font = `800 22px ${FONT_MONO}`
      ctx.textAlign = 'right'
      ctx.fillText(`${bar.val} / ${bar.max}`, rightCardX + rightCardW - 32, barY)
      ctx.textAlign = 'left'

      const trackY = barY + 34
      roundRectPath(ctx, rightCardX + 32, trackY, barW, 14, 7)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)'
      ctx.fill()

      const fillW = Math.max(12, Math.round((bar.val / bar.max) * barW))
      roundRectPath(ctx, rightCardX + 32, trackY, fillW, 14, 7)
      ctx.fillStyle = bar.color
      ctx.fill()

      barY += 80
    }

    // BPM Sync Strip
    const syncBoxY = midY + midH - 112
    roundRectPath(ctx, rightCardX + 32, syncBoxY, barW, 78, 16)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
    ctx.lineWidth = 1
    ctx.stroke()

    const pctA =
      analysis.pitchAdjustAPct === 0
        ? '0.0%'
        : `${analysis.pitchAdjustAPct > 0 ? '+' : ''}${analysis.pitchAdjustAPct}%`
    const pctB =
      analysis.pitchAdjustBPct === 0
        ? '0.0%'
        : `${analysis.pitchAdjustBPct > 0 ? '+' : ''}${analysis.pitchAdjustBPct}%`

    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#bae6fd'
    ctx.font = `700 21px ${FONT_MONO}`
    ctx.fillText(
      `Deck A: ${trackA.bpm} BPM (${pctA})`,
      rightCardX + 54,
      syncBoxY + 39,
    )

    ctx.fillStyle = '#4ade80'
    ctx.font = `800 24px ${FONT_MONO}`
    ctx.textAlign = 'center'
    ctx.fillText(`→ ${analysis.targetBpm} BPM ←`, rightCardX + rightCardW / 2, syncBoxY + 39)

    ctx.fillStyle = '#e9d5ff'
    ctx.font = `700 21px ${FONT_MONO}`
    ctx.textAlign = 'right'
    ctx.fillText(
      `Deck B: ${trackB.bpm} BPM (${pctB})`,
      rightCardX + rightCardW - 54,
      syncBoxY + 39,
    )
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'

    // Bottom Explanation & DJ Blueprint Card
    const botY = midY + midH + 30
    const botH = CANVAS_SIZE - botY - 84
    const botW = CANVAS_SIZE - pad * 2

    roundRectPath(ctx, pad, botY, botW, botH, 28)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)'
    ctx.lineWidth = 1.5
    ctx.stroke()

    let infoY = botY + 26
    const infoMaxW = botW - 64

    ctx.fillStyle = '#7dd3fc'
    ctx.font = `800 18px ${FONT_MONO}`
    ctx.fillText('WHY THIS MASHUP WORKS', pad + 32, infoY)
    infoY += 32

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.font = `500 23px ${FONT_SANS}`
    const whyLines = wrapLines(
      ctx,
      `${analysis.harmonicExplanation} ${analysis.bpmExplanation}`,
      infoMaxW,
      3,
    )
    for (const line of whyLines) {
      ctx.fillText(line, pad + 32, infoY)
      infoY += 32
    }

    infoY += 16
    ctx.fillStyle = '#4ade80'
    ctx.font = `800 18px ${FONT_MONO}`
    ctx.fillText('DJ MIXING BLUEPRINT', pad + 32, infoY)
    infoY += 30

    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
    ctx.font = `500 22px ${FONT_SANS}`
    const tipText = analysis.semitoneShiftHint
      ? `${analysis.djTip} ${analysis.semitoneShiftHint}`
      : analysis.djTip
    const tipLines = wrapLines(ctx, tipText, infoMaxW, 3)
    for (const line of tipLines) {
      ctx.fillText(line, pad + 32, infoY)
      infoY += 30
    }

    // Footer
    ctx.fillStyle = 'rgba(255, 255, 255, 0.44)'
    ctx.font = `600 18px ${FONT_SANS}`
    ctx.fillText(
      'SpotKit • MakeASet Mashup Finder — Generated in Browser',
      pad,
      CANVAS_SIZE - 52,
    )

    return canvas
  } finally {
    revokers.forEach((fn) => fn())
  }
}

function triggerUrlDownload(url: string, filename: string): void {
  const anchor = document.createElement('a')
  anchor.download = filename
  anchor.href = url
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

export async function downloadMashupImage(
  options: MashupImageExportOptions,
): Promise<MashupImageExportResult> {
  const filename = buildMashupFilename(
    options.analysis.trackA,
    options.analysis.trackB,
  )
  const canvas = await renderMashupCardCanvas(options)

  const blob = await new Promise<Blob | null>((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((b) => resolve(b), 'image/png')
    } else {
      resolve(null)
    }
  })

  if (
    blob &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const objectUrl = URL.createObjectURL(blob)
    triggerUrlDownload(objectUrl, filename)
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500)
    return { filename, delivery: 'downloaded' }
  }

  const dataUrl = canvas.toDataURL('image/png')
  triggerUrlDownload(dataUrl, filename)
  return { filename, delivery: 'downloaded' }
}
