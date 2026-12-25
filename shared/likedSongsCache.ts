// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

export const SHARED_LIKED_SONGS_CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours
export const SHARED_CACHE_DB_NAME = 'spotkit_shared_db'

const DB_VERSION = 1
const LIKED_SONGS_STORE = 'liked_songs'

export interface SharedLikedTrackItem<TTrack = unknown> {
  added_at: string
  track: TTrack | null
}

export interface CachedLikedSongsSnapshot<TTrack = unknown> {
  userId: string
  items: Array<SharedLikedTrackItem<TTrack>>
  savedAt: number
  expiresAt: number
}

interface CachedLikedSongsRecord {
  key: string
  userId: string
  items: Array<SharedLikedTrackItem<unknown>>
  savedAt: number
  expiresAt: number
}

const memoryLikedSongs = new Map<string, CachedLikedSongsRecord>()

function buildLikedSongsKey(userId: string): string {
  return `liked:${userId}`
}

function openSharedCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null)
  }

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(SHARED_CACHE_DB_NAME, DB_VERSION)

      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(LIKED_SONGS_STORE)) {
          db.createObjectStore(LIKED_SONGS_STORE, { keyPath: 'key' })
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

export async function getCachedLikedSongs<TTrack = unknown>(
  userId: string,
): Promise<CachedLikedSongsSnapshot<TTrack> | null> {
  const trimmedId = userId.trim()
  if (!trimmedId) return null

  const key = buildLikedSongsKey(trimmedId)
  const now = Date.now()
  const db = await openSharedCacheDb()

  if (!db) {
    const rec = memoryLikedSongs.get(key)
    if (rec && now < rec.expiresAt && Array.isArray(rec.items)) {
      return {
        userId: rec.userId,
        items: rec.items as Array<SharedLikedTrackItem<TTrack>>,
        savedAt: rec.savedAt,
        expiresAt: rec.expiresAt,
      }
    }
    return null
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(LIKED_SONGS_STORE, 'readonly')
      const req = tx.objectStore(LIKED_SONGS_STORE).get(key)

      req.onsuccess = () => {
        const rec = req.result as CachedLikedSongsRecord | undefined
        if (rec && now < rec.expiresAt && Array.isArray(rec.items)) {
          resolve({
            userId: rec.userId,
            items: rec.items as Array<SharedLikedTrackItem<TTrack>>,
            savedAt: rec.savedAt,
            expiresAt: rec.expiresAt,
          })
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

export async function setCachedLikedSongs<TTrack = unknown>(
  userId: string,
  items: Array<SharedLikedTrackItem<TTrack>>,
  ttlMs: number = SHARED_LIKED_SONGS_CACHE_TTL_MS,
): Promise<void> {
  const trimmedId = userId.trim()
  if (!trimmedId || ttlMs <= 0) return

  const key = buildLikedSongsKey(trimmedId)
  const now = Date.now()
  const record: CachedLikedSongsRecord = {
    key,
    userId: trimmedId,
    items: items as Array<SharedLikedTrackItem<unknown>>,
    savedAt: now,
    expiresAt: now + ttlMs,
  }

  memoryLikedSongs.set(key, record)

  const db = await openSharedCacheDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(LIKED_SONGS_STORE, 'readwrite')
      tx.objectStore(LIKED_SONGS_STORE).put(record)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

export async function clearCachedLikedSongs(userId?: string): Promise<void> {
  const trimmedId = userId?.trim()
  if (trimmedId) {
    memoryLikedSongs.delete(buildLikedSongsKey(trimmedId))
  } else {
    memoryLikedSongs.clear()
  }

  const db = await openSharedCacheDb()
  if (!db) return

  await new Promise<void>((resolve) => {
    try {
      if (!db.objectStoreNames.contains(LIKED_SONGS_STORE)) {
        resolve()
        return
      }
      const tx = db.transaction(LIKED_SONGS_STORE, 'readwrite')
      const store = tx.objectStore(LIKED_SONGS_STORE)
      if (trimmedId) {
        store.delete(buildLikedSongsKey(trimmedId))
      } else {
        store.clear()
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}
