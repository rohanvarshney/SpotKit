// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import JSZip from 'jszip'
import type { SpotifyExtendedStreamingRow } from './types'

function getBaseName(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  return normalized.split('/').pop() ?? normalized
}

function isStreamingHistoryAudioFile(path: string): boolean {
  return /^Streaming_History_Audio_.*\.json$/i.test(getBaseName(path))
}

function isStreamingHistoryVideoFile(path: string): boolean {
  return /^Streaming_History_Video_.*\.json$/i.test(getBaseName(path))
}

export type ZipAudioJsonFile = {
  path: string
  file: JSZip.JSZipObject
}

export type ZipHistoryFiles = {
  audioFiles: ZipAudioJsonFile[]
  videoFiles: ZipAudioJsonFile[]
}

export async function listHistoryJsonFilesFromZip(zipFile: File): Promise<ZipHistoryFiles> {
  const zip = await JSZip.loadAsync(zipFile)
  const audioFiles: ZipAudioJsonFile[] = []
  const videoFiles: ZipAudioJsonFile[] = []

  for (const [path, obj] of Object.entries(zip.files)) {
    if (obj.dir) continue
    if (isStreamingHistoryAudioFile(path)) {
      audioFiles.push({ path, file: obj })
    } else if (isStreamingHistoryVideoFile(path)) {
      videoFiles.push({ path, file: obj })
    }
  }

  audioFiles.sort((a, b) => a.path.localeCompare(b.path))
  videoFiles.sort((a, b) => a.path.localeCompare(b.path))
  return { audioFiles, videoFiles }
}

export async function listAudioJsonFilesFromZip(zipFile: File): Promise<ZipAudioJsonFile[]> {
  const { audioFiles } = await listHistoryJsonFilesFromZip(zipFile)
  return audioFiles
}

export async function readJsonArrayFromZipFile<T>(
  zipObj: JSZip.JSZipObject,
): Promise<T[]> {
  const text = await zipObj.async('text')
  const parsed = JSON.parse(text)
  if (!Array.isArray(parsed)) {
    throw new Error('Expected top-level JSON array')
  }
  return parsed as T[]
}

export async function readSpotifyAudioRowsFromZipFile(
  zipObj: JSZip.JSZipObject,
): Promise<SpotifyExtendedStreamingRow[]> {
  return readJsonArrayFromZipFile<SpotifyExtendedStreamingRow>(zipObj)
}
