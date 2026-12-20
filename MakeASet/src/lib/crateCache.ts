// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import type {
  AnalyzedCrate,
  AnalyzedTrack,
  AudioFeatureSource,
  BuildMode,
  SourceMode,
  SpotifyAudioFeatures,
} from '../types/spotify'
import { parsePlaylistId } from './camelotEngine'

export const CRATE_CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours
export const TRACK_FEATURES_CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours

const DB_NAME = 'spotkit_makeaset_db'
const DB_VERSION = 1
const CRATE_STORE = 'crates'
const TRACK_FEATURES_STORE = 'track_features'
const META_STORE = 'meta'
const ACTIVE_SESSION_KEY = 'active_session'

interface CachedCrateRecord {
  key: string
  crate: AnalyzedCrate
  savedAt: number
  expiresAt: number
}

interface CachedTrackFeatureRecord {
  trackId: string
  feat: SpotifyAudioFeatures
  source: AudioFeatureSource
  savedAt: number
  expiresAt: number
}

interface ActiveSessionMetaRecord {
  key: string
  crateKey: string
  buildMode: BuildMode
  playlistUrl: string
  maxTracks: number | null
  savedAt: number
  expiresAt: number
}

export interface ActiveCrateSnapshot {
  crate: AnalyzedCrate
  buildMode: BuildMode
  playlistUrl: string
  maxTracks: number | null
}

export interface CachedTrackFeatureEntry {
  trackId: string
  feat: SpotifyAudioFeatures
  source: AudioFeatureSource
}

// In-memory fallback for environments where IndexedDB is unavailable or blocked
const memoryCrates = new Map<string, CachedCrateRecord>()
const memoryTrackFeatures = new Map<string, CachedTrackFeatureRecord>()
let memoryActiveMeta: ActiveSessionMetaRecord | null = null

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null)
  }

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION)

      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(CRATE_STORE)) {
          db.createObjectStore(CRATE_STORE, { keyPath: 'key' })
        }
        if (!db.objectStoreNames.contains(TRACK_FEATURES_STORE)) {
          db.createObjectStore(TRACK_FEATURES_STORE, { keyPath: 'trackId' })
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: 'key' })
        }
      }

      request.onsuccess = () => {
        resolve(request.result)
      }

      request.onerror = () => {
        resolve(null)
      }
    } catch {
      resolve(null)
    }
  })
}

export function buildCrateCacheKey(
  sourceMode: SourceMode,
  playlistUrlOrId?: string,
): string {
  if (sourceMode === 'liked') {
    return 'liked'
  }
  const parsedId = parsePlaylistId(playlistUrlOrId ?? '') ?? ''
  return `${sourceMode}:${parsedId}`
}

export function formatCrateSyncAge(iso?: string): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ''
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000))
  if (diffMin < 1) return 'Synced just now • 24h cache'
  if (diffMin < 60) return `Synced ${diffMin}m ago • 24h cache`
  const diffHr = Math.floor(diffMin / 60)
  return `Synced ${diffHr}h ago • 24h cache`
}

function trackToAudioFeatures(track: AnalyzedTrack): SpotifyAudioFeatures {
  return {
    id: track.id,
    tempo: track.bpm,
    key: track.pitchClass,
    mode: track.mode,
    energy: track.energy,
    danceability: track.danceability,
    valence: track.valence,
  }
}

function isCacheableTrackSource(source: AudioFeatureSource): boolean {
  return source === 'spotify' || source === 'reccobeats' || source === 'manual'
}

export async function getCachedAnalyzedCrate(
  sourceMode: SourceMode,
  playlistUrlOrId?: string,
): Promise<AnalyzedCrate | null> {
  const cacheKey = buildCrateCacheKey(sourceMode, playlistUrlOrId)
  const now = Date.now()
  const db = await openCacheDb()

  if (!db) {
    const rec = memoryCrates.get(cacheKey)
    if (rec && now < rec.expiresAt) {
      return rec.crate
    }
    return null
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(CRATE_STORE, 'readonly')
      const req = tx.objectStore(CRATE_STORE).get(cacheKey)

      req.onsuccess = () => {
        const record = req.result as CachedCrateRecord | undefined
        if (record && now < record.expiresAt && record.crate) {
          resolve(record.crate)
        } else {
          resolve(null)
        }
      }

      req.onerror = () => {
        resolve(null)
      }
    } catch {
      resolve(null)
    }
  })
}

export async function getActiveCachedCrate(): Promise<ActiveCrateSnapshot | null> {
  const now = Date.now()
  const db = await openCacheDb()

  if (!db) {
    if (!memoryActiveMeta || now >= memoryActiveMeta.expiresAt) {
      return null
    }
    const crateRec = memoryCrates.get(memoryActiveMeta.crateKey)
    if (!crateRec || now >= crateRec.expiresAt) {
      return null
    }
    return {
      crate: crateRec.crate,
      buildMode: memoryActiveMeta.buildMode,
      playlistUrl: memoryActiveMeta.playlistUrl,
      maxTracks: memoryActiveMeta.maxTracks,
    }
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([META_STORE, CRATE_STORE], 'readonly')
      const metaReq = tx.objectStore(META_STORE).get(ACTIVE_SESSION_KEY)

      metaReq.onsuccess = () => {
        const meta = metaReq.result as ActiveSessionMetaRecord | undefined
        if (!meta || now >= meta.expiresAt || !meta.crateKey) {
          resolve(null)
          return
        }

        const crateReq = tx.objectStore(CRATE_STORE).get(meta.crateKey)
        crateReq.onsuccess = () => {
          const crateRec = crateReq.result as CachedCrateRecord | undefined
          if (crateRec && now < crateRec.expiresAt && crateRec.crate) {
            resolve({
              crate: crateRec.crate,
              buildMode: meta.buildMode,
              playlistUrl: meta.playlistUrl,
              maxTracks: meta.maxTracks,
            })
          } else {
            resolve(null)
          }
        }
        crateReq.onerror = () => resolve(null)
      }

      metaReq.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export async function setCachedAnalyzedCrate(
  crate: AnalyzedCrate,
  options?: {
    buildMode?: BuildMode
    playlistUrl?: string
    maxTracks?: number | null
    ttlMs?: number
  },
): Promise<void> {
  if (crate.isDemo) return

  const ttlMs = options?.ttlMs ?? CRATE_CACHE_TTL_MS
  const playlistUrl =
    options?.playlistUrl ?? crate.playlistMeta?.externalUrl ?? crate.playlistMeta?.id ?? ''
  const cacheKey = buildCrateCacheKey(
    crate.sourceMode,
    playlistUrl || crate.playlistMeta?.id,
  )
  const now = Date.now()

  const crateRecord: CachedCrateRecord = {
    key: cacheKey,
    crate,
    savedAt: now,
    expiresAt: now + ttlMs,
  }

  const metaRecord: ActiveSessionMetaRecord = {
    key: ACTIVE_SESSION_KEY,
    crateKey: cacheKey,
    buildMode: options?.buildMode ?? 'auto',
    playlistUrl,
    maxTracks: options?.maxTracks ?? null,
    savedAt: now,
    expiresAt: now + ttlMs,
  }

  memoryCrates.set(cacheKey, crateRecord)
  memoryActiveMeta = metaRecord

  const featureRecords: CachedTrackFeatureRecord[] = []
  for (const track of crate.tracks) {
    if (track?.id && isCacheableTrackSource(track.featureSource)) {
      const rec: CachedTrackFeatureRecord = {
        trackId: track.id,
        feat: trackToAudioFeatures(track),
        source: track.featureSource,
        savedAt: now,
        expiresAt: now + TRACK_FEATURES_CACHE_TTL_MS,
      }
      memoryTrackFeatures.set(track.id, rec)
      featureRecords.push(rec)
    }
  }

  const db = await openCacheDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      const storeNames = [CRATE_STORE, META_STORE]
      if (db.objectStoreNames.contains(TRACK_FEATURES_STORE)) {
        storeNames.push(TRACK_FEATURES_STORE)
      }
      const tx = db.transaction(storeNames, 'readwrite')
      tx.objectStore(CRATE_STORE).put(crateRecord)
      tx.objectStore(META_STORE).put(metaRecord)

      if (storeNames.includes(TRACK_FEATURES_STORE)) {
        const featStore = tx.objectStore(TRACK_FEATURES_STORE)
        for (const rec of featureRecords) {
          featStore.put(rec)
        }
      }

      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function updateActiveCacheMeta(
  updates: Partial<{ buildMode: BuildMode; maxTracks: number | null }>,
): Promise<void> {
  const now = Date.now()
  if (memoryActiveMeta && now < memoryActiveMeta.expiresAt) {
    memoryActiveMeta = {
      ...memoryActiveMeta,
      ...updates,
    }
  }

  const db = await openCacheDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(META_STORE, 'readwrite')
      const store = tx.objectStore(META_STORE)
      const req = store.get(ACTIVE_SESSION_KEY)

      req.onsuccess = () => {
        const existing = req.result as ActiveSessionMetaRecord | undefined
        if (existing && now < existing.expiresAt) {
          const updated: ActiveSessionMetaRecord = {
            ...existing,
            ...updates,
          }
          memoryActiveMeta = updated
          store.put(updated)
        }
      }

      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function getCachedTrackFeatures(
  trackIds: string[],
): Promise<
  Record<string, { feat: SpotifyAudioFeatures; source: AudioFeatureSource }>
> {
  const result: Record<
    string,
    { feat: SpotifyAudioFeatures; source: AudioFeatureSource }
  > = {}
  if (trackIds.length === 0) return result

  const now = Date.now()
  const db = await openCacheDb()

  if (!db) {
    for (const id of trackIds) {
      const rec = memoryTrackFeatures.get(id)
      if (rec && now < rec.expiresAt) {
        result[id] = { feat: rec.feat, source: rec.source }
      }
    }
    return result
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TRACK_FEATURES_STORE, 'readonly')
      const store = tx.objectStore(TRACK_FEATURES_STORE)
      let pending = trackIds.length

      for (const id of trackIds) {
        const req = store.get(id)
        req.onsuccess = () => {
          const rec = req.result as CachedTrackFeatureRecord | undefined
          if (rec && now < rec.expiresAt && rec.feat) {
            result[id] = { feat: rec.feat, source: rec.source }
          }
          pending -= 1
          if (pending === 0) resolve(result)
        }
        req.onerror = () => {
          pending -= 1
          if (pending === 0) resolve(result)
        }
      }
    } catch {
      resolve(result)
    }
  })
}

export async function setCachedTrackFeatures(
  entries: CachedTrackFeatureEntry[],
  ttlMs: number = TRACK_FEATURES_CACHE_TTL_MS,
): Promise<void> {
  const valid = entries.filter(
    (e) => Boolean(e?.trackId) && isCacheableTrackSource(e.source),
  )
  if (valid.length === 0) return

  const now = Date.now()
  const records: CachedTrackFeatureRecord[] = valid.map((e) => {
    const rec: CachedTrackFeatureRecord = {
      trackId: e.trackId,
      feat: e.feat,
      source: e.source,
      savedAt: now,
      expiresAt: now + ttlMs,
    }
    memoryTrackFeatures.set(e.trackId, rec)
    return rec
  })

  const db = await openCacheDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(TRACK_FEATURES_STORE, 'readwrite')
      const store = tx.objectStore(TRACK_FEATURES_STORE)
      for (const rec of records) {
        store.put(rec)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function clearCachedCrates(): Promise<void> {
  memoryCrates.clear()
  memoryTrackFeatures.clear()
  memoryActiveMeta = null

  const db = await openCacheDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      const storeNames = [CRATE_STORE, TRACK_FEATURES_STORE, META_STORE].filter(
        (name) => db.objectStoreNames.contains(name),
      )
      if (storeNames.length === 0) {
        resolve()
        return
      }
      const tx = db.transaction(storeNames, 'readwrite')
      for (const name of storeNames) {
        tx.objectStore(name).clear()
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}
