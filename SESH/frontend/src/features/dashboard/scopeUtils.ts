// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import type { ScopeBucket, SummaryResult, TimeWindowKey } from '../../lib/spotify/types'

export type RankingsScope =
  | { kind: 'window'; key: TimeWindowKey }
  | { kind: 'year'; year: string }

export function windowLabel(key: TimeWindowKey): string {
  switch (key) {
    case 'last_1_month':
      return 'Last 1 Month'
    case 'last_1_year':
      return 'Last 1 Year'
    case 'last_5_years':
      return 'Last 5 Years'
    case 'all_time':
      return 'All-Time'
  }
}

export function getScopeBucket(summary: SummaryResult, scope: RankingsScope): ScopeBucket {
  if (scope.kind === 'window') {
    return summary.windows[scope.key]
  }
  return (
    summary.yearly[scope.year] ?? {
      stats: {
        totalMsPlayed: 0,
        totalPlays: 0,
        uniqueSongs: 0,
        uniqueAlbums: 0,
        uniqueArtists: 0,
        skipCount: 0,
        completedCount: 0,
        shuffleCount: 0,
        offlineCount: 0,
        activeDays: 0,
      },
      songs: [],
      albums: [],
      artists: [],
    }
  )
}
