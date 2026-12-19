// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useId, useState } from 'react'

type Props = {
  title: React.ReactNode
  subtitle: React.ReactNode
  onFile: (file: File) => void
  onLoadDemo?: () => void
  extra?: React.ReactNode
}

export function UploadDropzone({
  title,
  subtitle,
  onFile,
  onLoadDemo,
  extra,
}: Props) {
  const reactId = useId()
  const fileInputId = `zip-input-${reactId}`
  const [isDragging, setIsDragging] = useState(false)
  const [showGuide, setShowGuide] = useState(false)

  return (
    <div className="heroContainer">
      <section className="card heroCard">
        <div className="heroBadge">SPOTKIT • SESH</div>
        <h1 className="heroTitle">{title}</h1>
        <p className="heroLead">{subtitle}</p>

        <div className="featurePills">
          <span className="pill">📈 Timeline &amp; Era Trends</span>
          <span className="pill">🕒 7×24 Listening Clock &amp; Streaks</span>
          <span className="pill">⏭️ Playback DNA &amp; Skip Loyalty</span>
          <span className="pill">🌍 Devices, Travel &amp; Podcasts</span>
          <span className="pill">🔒 100% Private In-Browser</span>
        </div>

        <div
          className={isDragging ? 'dropzone dragging' : 'dropzone'}
          onDragOver={(e) => {
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setIsDragging(false)
            const f = e.dataTransfer.files?.[0]
            if (f) onFile(f)
          }}
        >
          <div className="dropzoneInner">
            <div className="dropIcon">📊</div>
            <div className="dropTitle">
              Drag &amp; drop your <code>my_spotify_data.zip</code> archive here
            </div>
            <div className="dropHint">
              Supports Spotify Extended Streaming History exports (audio &amp; video JSON files inside ZIP)
            </div>
            <div className="dropActions">
              <label className="button spotifyBtn" htmlFor={fileInputId}>
                Choose ZIP Archive
              </label>
              {onLoadDemo && (
                <button
                  type="button"
                  className="button demoBtn"
                  onClick={onLoadDemo}
                >
                  ▶ Try Interactive Demo
                </button>
              )}
            </div>
            <input
              id={fileInputId}
              type="file"
              accept=".zip,application/zip"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) onFile(f)
              }}
            />
          </div>
        </div>

        <div className="configSection">
          <button
            type="button"
            className="textLinkBtn"
            onClick={() => setShowGuide((v) => !v)}
          >
            {showGuide ? '▾' : '▸'} How to request your Extended Streaming History ZIP from Spotify{' '}
            <span className="statusTag ok">100% Local Processing</span>
          </button>

          {showGuide && (
            <div className="configHint" style={{ marginTop: 14 }}>
              <ol className="guideStepsList">
                <li>
                  Open{' '}
                  <a
                    href="https://www.spotify.com/account/privacy/"
                    target="_blank"
                    rel="noreferrer"
                    className="allowlistLink"
                  >
                    spotify.com/account/privacy
                  </a>{' '}
                  and sign in to your Spotify account.
                </li>
                <li>
                  Scroll to <strong>Download your data</strong>, check{' '}
                  <strong>Extended streaming history</strong> (this includes your full lifetime JSON logs, unlike the 1-year Account Data package), and submit your request.
                </li>
                <li>
                  Confirm the verification email from Spotify. Once ready, download{' '}
                  <code>my_spotify_data.zip</code> and drop it directly above—nothing leaves your browser.
                </li>
              </ol>
            </div>
          )}
        </div>

        {extra}
      </section>
    </div>
  )
}
