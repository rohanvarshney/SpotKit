// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

/// <reference lib="webworker" />

import type { MusicStream, NonMusicStream, WorkerRequest, WorkerResponse } from '../lib/spotify/types'
import { listHistoryJsonFilesFromZip, readSpotifyAudioRowsFromZipFile } from '../lib/spotify/parseZip'
import { normalizeMusicStream, normalizeNonMusicStream, summarizeStreams } from '../lib/spotify/aggregate'

function post(msg: WorkerResponse) {
  self.postMessage(msg)
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  try {
    const req = e.data
    if (req.type !== 'processZip') return

    post({
      type: 'progress',
      progress: {
        stage: 'unzip',
        message: 'Opening ZIP archive and indexing streaming history files…',
        percent: 6,
        recentLogs: [`Opened ${req.zipFile.name}`],
      },
    })

    const { audioFiles, videoFiles } = await listHistoryJsonFilesFromZip(req.zipFile)
    const totalFiles = audioFiles.length + videoFiles.length
    if (audioFiles.length === 0) {
      throw new Error('No Streaming_History_Audio_*.json files found in ZIP.')
    }

    const streams: MusicStream[] = []
    const nonMusicStreams: NonMusicStream[] = []
    const recentLogs: string[] = [
      `Found ${audioFiles.length} audio file(s)${videoFiles.length > 0 ? ` & ${videoFiles.length} video file(s)` : ''}`,
    ]

    const pushLog = (entry: string) => {
      recentLogs.unshift(entry)
      if (recentLogs.length > 5) recentLogs.length = 5
    }

    post({
      type: 'progress',
      progress: {
        stage: 'parse',
        message: `Parsing ${totalFiles} streaming history JSON file(s)…`,
        processedFiles: 0,
        totalFiles,
        streamsParsed: 0,
        percent: 12,
        recentLogs: [...recentLogs],
      },
    })

    let processed = 0
    for (const { file, path } of audioFiles) {
      const rows = await readSpotifyAudioRowsFromZipFile(file)
      for (const row of rows) {
        const m = normalizeMusicStream(row)
        if (m) {
          streams.push(m)
          continue
        }
        const nm = normalizeNonMusicStream(row, false)
        if (nm) nonMusicStreams.push(nm)
      }
      processed += 1
      const baseName = path.split('/').pop() ?? path
      pushLog(`Parsed ${baseName} (${streams.length.toLocaleString()} music streams)`)
      post({
        type: 'progress',
        progress: {
          stage: 'parse',
          message: `Parsed ${processed}/${totalFiles}: ${baseName}`,
          processedFiles: processed,
          totalFiles,
          streamsParsed: streams.length,
          percent: Math.min(72, Math.round(12 + (processed / totalFiles) * 60)),
          recentLogs: [...recentLogs],
        },
      })
    }

    for (const { file, path } of videoFiles) {
      const rows = await readSpotifyAudioRowsFromZipFile(file)
      for (const row of rows) {
        const nm = normalizeNonMusicStream(row, true)
        if (nm) nonMusicStreams.push(nm)
      }
      processed += 1
      const baseName = path.split('/').pop() ?? path
      pushLog(`Indexed video history: ${baseName}`)
      post({
        type: 'progress',
        progress: {
          stage: 'parse',
          message: `Parsed ${processed}/${totalFiles}: ${baseName}`,
          processedFiles: processed,
          totalFiles,
          streamsParsed: streams.length,
          percent: Math.min(75, Math.round(12 + (processed / totalFiles) * 63)),
          recentLogs: [...recentLogs],
        },
      })
    }

    post({
      type: 'progress',
      progress: {
        stage: 'analyze',
        message: 'Analyzing circadian rhythm, streaks, discovery & platform footprint…',
        processedFiles: totalFiles,
        totalFiles,
        streamsParsed: streams.length,
        percent: 84,
        recentLogs: ['Computing 7×24 listening heatmap & continuous sessions…', ...recentLogs.slice(0, 4)],
      },
    })

    post({
      type: 'progress',
      progress: {
        stage: 'aggregate',
        message: 'Aggregating rolling windows, calendar eras & top rankings…',
        processedFiles: totalFiles,
        totalFiles,
        streamsParsed: streams.length,
        percent: 94,
        recentLogs: ['Finalizing top songs, albums, artists & yearly trends…', ...recentLogs.slice(0, 4)],
      },
    })

    const summary = summarizeStreams(streams, req.topN, {
      useUtc: false,
      nonMusicStreams,
      sourceLabel: req.zipFile.name,
      parsedFilesCount: totalFiles,
    })

    post({ type: 'result', summary })
    post({ type: 'progress', progress: { stage: 'done', message: 'Done.' } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    post({ type: 'error', error: msg })
  }
}
