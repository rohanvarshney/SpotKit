// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import type { BuildMode } from '../types/spotify'

interface ModeToggleProps {
  mode: BuildMode
  onChange: (mode: BuildMode) => void
  variant?: 'cards' | 'compact'
}

export function ModeToggle({
  mode,
  onChange,
  variant = 'compact',
}: ModeToggleProps) {
  if (variant === 'cards') {
    return (
      <div
        className="modeToggleCardsGrid"
        role="radiogroup"
        aria-label="Set Building Mode"
      >
        <button
          type="button"
          role="radio"
          aria-checked={mode === 'auto'}
          className={`modeToggleCard ${mode === 'auto' ? 'selected' : ''}`}
          onClick={() => onChange('auto')}
        >
          <div className="sourceOptionHeader">
            <span className="sourceOptionIcon">⚡</span>
            <span className="sourceDefaultBadge">Default</span>
          </div>
          <div className="sourceOptionTitle">Automatic</div>
          <div className="sourceOptionDesc">
            Automatically sequences the full crate (or an optimal X-track
            subset) with recursive lookahead, 2-opt polish, and live narrated
            thought logs.
          </div>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={mode === 'manual'}
          className={`modeToggleCard ${mode === 'manual' ? 'selected' : ''}`}
          onClick={() => onChange('manual')}
        >
          <div className="sourceOptionHeader">
            <span className="sourceOptionIcon">🎛️</span>
            <span className="sourceComboBadge">Interactive</span>
          </div>
          <div className="sourceOptionTitle">Manual</div>
          <div className="sourceOptionDesc">
            Pick your opening track and build step-by-step with live
            Cohesion-scored rankings that re-sort around every choice.
          </div>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={mode === 'song'}
          className={`modeToggleCard ${mode === 'song' ? 'selected' : ''}`}
          onClick={() => onChange('song')}
        >
          <div className="sourceOptionHeader">
            <span className="sourceOptionIcon">🎵</span>
            <span className="sourceReadyBadge">Mashup Finder</span>
          </div>
          <div className="sourceOptionTitle">Song</div>
          <div className="sourceOptionDesc">
            Give one song and a crate — find the best mashup partner with a
            Camelot wheel map, BPM sync math, and a downloadable PNG visual.
          </div>
        </button>
      </div>
    )
  }

  return (
    <div
      className="modeToggleGroup"
      role="radiogroup"
      aria-label="Set Building Mode"
    >
      <button
        type="button"
        role="radio"
        aria-checked={mode === 'auto'}
        className={`modeToggleBtn ${mode === 'auto' ? 'active' : ''}`}
        onClick={() => onChange('auto')}
      >
        ⚡ Automatic
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={mode === 'manual'}
        className={`modeToggleBtn ${mode === 'manual' ? 'active' : ''}`}
        onClick={() => onChange('manual')}
      >
        🎛️ Manual
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={mode === 'song'}
        className={`modeToggleBtn ${mode === 'song' ? 'active' : ''}`}
        onClick={() => onChange('song')}
      >
        🎵 Song
      </button>
    </div>
  )
}
