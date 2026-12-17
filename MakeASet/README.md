# MakeASet

**MakeASet** is an automatic and manual harmonic & tempo DJ set-building web application in the `SpotKit` suite built with React, TypeScript, Vite, and the Spotify Web API.

## Features

- **Automatic, Manual & Song Mode Toggle**: Choose **Automatic** (default), **Manual**, or **Song** (Mashup Finder) on the setup screen, and switch live between modes inside the workspace without re-fetching or re-analyzing your crate.
- **Song Mode (Mashup Finder + Downloadable Visual)**: Give one anchor song (via Spotify Track URL or by picking from your crate) plus a crate, pick a second song from compatibility-ranked matches, view the interactive SVG Camelot wheel, BPM sync math, and mixing explanation, and click **Download Mashup Visual (PNG)** to save an 1800×1800 mashup card.
- **Source Confirmation & Public Playlist URL Support**: Assumes your Spotify **Liked Songs** by default and pauses at a confirmation dialog where you explicitly click **Continue**, or paste a public Spotify playlist URL (or combine both into one crate).
- **Track-by-Track Harmonic & BPM Analysis**: Resolves tempo, pitch class, mode, and energy per track (trying Spotify `/v1/audio-features`, with automatic fallback to ReccoBeats public audio lookup and deterministic metadata estimation) and resolves every track's **song key** (`1A`–`12B` / musical key).
- **Automatic Mode (Recursive + Iterative Sequencer)**: Automatically sequences the entire crate (or an optimal `X`-track subset) with recursive lookahead, 2-opt polish, live narrated thought-process logs, and interactive reorder/insert/rerun controls.
- **Manual Mode (Cohesion-Ranked Next-Track Sequencing)**:
  1. Filter and choose your opening track from the analyzed crate.
  2. Every remaining track is scored (`0–100% Cohesion`) against your **newest selected song** based on song key harmonic distance, BPM proximity (including half/double-time locks), and energy continuity.
  3. With every pick or revert, all remaining tracks automatically re-sort by Cohesion Score around the newest anchor.
- **Final Tracklist & Spotify Export**: Export your sequenced set directly to a new Spotify playlist, or copy the formatted tracklist.
- **Interactive Demo Mode**: Try both Automatic and Manual workflows—including source confirmation, track-by-track analysis, live narration, cohesion re-sorting, revert, and playlist export preview—without signing in.

## Quick Start

```bash
cd MakeASet
npm install
npm run dev
```

Open `http://127.0.0.1:5174/`.

## Copyright & Disclaimer

Copyright © 2026 Rohan Varshney. All Rights Reserved. See root [LICENSE](../LICENSE) and [NOTICE](../NOTICE).
MakeASet is an independent tool and is not affiliated with, endorsed by, or sponsored by Spotify AB.
