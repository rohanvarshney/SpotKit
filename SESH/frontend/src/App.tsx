// SPDX-FileCopyrightText: 2026 Rohan Varshney
// SPDX-License-Identifier: LicenseRef-Proprietary

import { useEffect, useRef, useState } from 'react'
import freehandSignatureUrl from './assets/freehand-signature-3.png'
import brandLogoUrl from './assets/logo-transparent.png'
import { Dashboard } from './features/dashboard/Dashboard'
import { ProcessingScreen } from './features/loading/ProcessingScreen'
import { UploadDropzone } from './features/upload/UploadDropzone'
import type {
  ProcessorProgress,
  SummaryResult,
  WorkerResponse,
} from './lib/spotify/types'
import { DEMO_PROCESSING_FRAMES, getDemoSummary } from './mocks/demoData'
import './App.css'

function hasDemoQueryParam(): boolean {
  const params = new URLSearchParams(window.location.search)
  return params.has('demo') || window.location.hash === '#demo'
}

function clearDemoQueryParam(): void {
  if (!hasDemoQueryParam()) return
  const url = new URL(window.location.href)
  url.searchParams.delete('demo')
  if (url.hash === '#demo') url.hash = ''
  window.history.replaceState(null, '', url.toString())
}

function App() {
  const [initialDemo] = useState(() => hasDemoQueryParam())
  const [mode, setMode] = useState<'idle' | 'processing' | 'results' | 'error'>(
    initialDemo ? 'results' : 'idle',
  )
  const [progress, setProgress] = useState<ProcessorProgress | null>(null)
  const [summary, setSummary] = useState<SummaryResult | null>(() =>
    initialDemo ? getDemoSummary() : null,
  )
  const [isDemo, setIsDemo] = useState(initialDemo)
  const [isDemoPreview, setIsDemoPreview] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const workerRef = useRef<Worker | null>(null)
  const demoTimerRef = useRef<number | null>(null)
  const savedUserSummaryRef = useRef<SummaryResult | null>(null)
  const topN = 50

  const clearDemoTimer = () => {
    if (demoTimerRef.current !== null) {
      window.clearInterval(demoTimerRef.current)
      demoTimerRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      workerRef.current?.terminate()
      workerRef.current = null
      clearDemoTimer()
    }
  }, [])

  const onFile = async (file: File) => {
    clearDemoTimer()
    clearDemoQueryParam()
    setError(null)
    setSummary(null)
    setIsDemo(false)
    setIsDemoPreview(false)
    setProgress({
      stage: 'unzip',
      message: 'Opening ZIP archive…',
      percent: 6,
      recentLogs: [`Selected ${file.name}`],
    })
    setMode('processing')

    if (workerRef.current) workerRef.current.terminate()
    const w = new Worker(
      new URL('./workers/spotifyProcessor.worker.ts', import.meta.url),
      { type: 'module' },
    )
    workerRef.current = w

    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data
      if (msg.type === 'progress') setProgress(msg.progress)
      if (msg.type === 'result') {
        savedUserSummaryRef.current = msg.summary
        setSummary(msg.summary)
        setMode('results')
      }
      if (msg.type === 'error') {
        setError(msg.error)
        setMode('error')
      }
    }

    w.onerror = (evt) => {
      setError(evt.message || 'Worker crashed')
      setMode('error')
    }

    w.postMessage({ type: 'processZip', zipFile: file, topN })
  }

  const handleStartDemo = (withLoadingPreview: boolean) => {
    workerRef.current?.terminate()
    workerRef.current = null
    clearDemoTimer()
    setError(null)
    setIsDemo(true)

    if (!withLoadingPreview) {
      setIsDemoPreview(false)
      setProgress(null)
      setSummary(getDemoSummary())
      setMode('results')
      return
    }

    setIsDemoPreview(true)
    setProgress(DEMO_PROCESSING_FRAMES[0])
    setMode('processing')

    let idx = 0
    demoTimerRef.current = window.setInterval(() => {
      idx += 1
      if (idx < DEMO_PROCESSING_FRAMES.length) {
        setProgress(DEMO_PROCESSING_FRAMES[idx])
      } else {
        clearDemoTimer()
        setIsDemoPreview(false)
        setProgress(null)
        setSummary(getDemoSummary())
        setMode('results')
      }
    }, 450)
  }

  const handleSkipDemoPreview = () => {
    clearDemoTimer()
    setIsDemoPreview(false)
    setProgress(null)
    setSummary(getDemoSummary())
    setMode('results')
  }

  const handleCancelProcessing = () => {
    workerRef.current?.terminate()
    workerRef.current = null
    clearDemoTimer()
    setProgress(null)
    if (isDemoPreview) {
      clearDemoQueryParam()
      setIsDemo(false)
      setIsDemoPreview(false)
      if (savedUserSummaryRef.current) {
        setSummary(savedUserSummaryRef.current)
        setMode('results')
        return
      }
    }
    setMode('idle')
  }

  const handleExitDemoOrReset = () => {
    clearDemoTimer()
    setError(null)
    setProgress(null)
    setIsDemoPreview(false)
    if (isDemo) {
      clearDemoQueryParam()
      setIsDemo(false)
      if (savedUserSummaryRef.current) {
        setSummary(savedUserSummaryRef.current)
        setMode('results')
        return
      }
      setSummary(null)
      setMode('idle')
      return
    }
    savedUserSummaryRef.current = null
    setSummary(null)
    setMode('idle')
  }

  return (
    <div className="appShell">
      <header className="appHeader">
        <div className="headerRow">
          <div className="headerBrandGroup">
            <div>
              <div className="brandTitle">
                <span className="brandAccent">SpotKit</span> / SESH
              </div>
              <div className="brandSubtitle">
                Spotify Extended Streaming History archive visualizer
              </div>
            </div>
            <div className="brandBreakLogos" aria-label="Rohan Varshney Signature Mark">
              <img
                src={brandLogoUrl}
                alt="RovA Logo"
                className="brandLogoImg"
              />
              <span className="brandBreakDot">•</span>
              <img
                src={freehandSignatureUrl}
                alt="RovA Hand Signature"
                className="brandSignatureImg"
              />
            </div>
          </div>
          <div className="row">
            {!isDemo && (
              <button
                type="button"
                className="button demoBtn small"
                onClick={() => handleStartDemo(false)}
                title="Explore SESH with a 6-year SpotKit Demo Archive — your loaded data is not touched"
              >
                ▶ Interactive Demo
              </button>
            )}
            <a href="../" className="button secondary small">
              ← SpotKit Hub
            </a>
          </div>
        </div>
      </header>

      <main className="appMain">
        {mode === 'idle' && (
          <UploadDropzone
            title={
              <>
                Explore your complete <span>Spotify listening history.</span>
              </>
            }
            subtitle={
              <>
                <strong>SESH</strong> unpacks your{' '}
                <code>my_spotify_data.zip</code> Extended Streaming History
                100% locally in your browser—revealing listening trends over time,
                musical eras, circadian habits, device evolution, and top rankings.
              </>
            }
            onFile={(f) => void onFile(f)}
            onLoadDemo={() => handleStartDemo(true)}
          />
        )}

        {mode === 'processing' && (
          <ProcessingScreen
            progress={progress}
            isDemoPreview={isDemoPreview}
            onSkipDemoPreview={handleSkipDemoPreview}
            onCancel={handleCancelProcessing}
          />
        )}

        {mode === 'error' && (
          <div className="heroContainer">
            <section className="card">
              <div className="heroBadge">ARCHIVE ERROR</div>
              <h2 className="loadingTitle" style={{ marginTop: 10 }}>
                Could not process ZIP archive
              </h2>
              <pre className="errorBox">{error ?? 'Unknown error'}</pre>
              <div className="row" style={{ marginTop: 18 }}>
                <button
                  type="button"
                  className="button spotifyBtn"
                  onClick={() => {
                    setError(null)
                    setMode('idle')
                  }}
                >
                  Try Another ZIP
                </button>
                <button
                  type="button"
                  className="button demoBtn"
                  onClick={() => handleStartDemo(true)}
                >
                  ▶ Try Interactive Demo
                </button>
              </div>
            </section>
          </div>
        )}

        {mode === 'results' && summary && (
          <Dashboard
            summary={summary}
            isDemo={isDemo}
            onStartDemo={handleStartDemo}
            onUploadFile={(f) => void onFile(f)}
            onReset={handleExitDemoOrReset}
          />
        )}
      </main>

      <footer className="siteFooter">
        © 2026 Rohan Varshney. All Rights Reserved. SESH is an independent
        project in the SpotKit suite and is not affiliated with, endorsed by, or
        sponsored by Spotify AB.
      </footer>
    </div>
  )
}

export default App
