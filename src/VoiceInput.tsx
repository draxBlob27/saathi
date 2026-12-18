import { useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, Mic, RotateCcw, Square } from 'lucide-react'
import { Progress } from './Progress'
import './voice-input.css'

const SAMPLE_RATE = 16000
const MAX_RECORD_SECONDS = 24

type Phase = 'ready' | 'permission' | 'recording' | 'transcribing' | 'review'

type Capture = {
  controller: AbortController
  stream?: MediaStream
  recorder?: MediaRecorder
  stopTimer?: number
  clock?: number
}

type VoiceInputProps = {
  journeyId: string
  pausedByDialog?: boolean
  patientName: string
  doctorName: string
  busy: boolean
  onSubmit: (text: string) => void
  onFallback: () => void
}

function releaseMicrophone(capture: Capture) {
  window.clearTimeout(capture.stopTimer)
  window.clearInterval(capture.clock)
  capture.stream?.getTracks().forEach((track) => track.stop())
}

function cancelCapture(capture: Capture) {
  capture.controller.abort()
  if (capture.recorder) {
    capture.recorder.ondataavailable = null
    capture.recorder.onstop = null
    capture.recorder.onerror = null
    if (capture.recorder.state !== 'inactive') capture.recorder.stop()
  }
  releaseMicrophone(capture)
}

async function pcmFromRecording(recording: Blob): Promise<ArrayBuffer> {
  const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE)
  const audio = await decoder.decodeAudioData(await recording.arrayBuffer())
  const samples = Math.round(audio.duration * SAMPLE_RATE)
  if (samples < SAMPLE_RATE || samples > 25 * SAMPLE_RATE) {
    throw new Error('Record a message between 1 and 24 seconds, then try again.')
  }

  const mono = new OfflineAudioContext(1, samples, SAMPLE_RATE)
  const source = mono.createBufferSource()
  source.buffer = audio
  source.connect(mono.destination)
  source.start()
  const rendered = (await mono.startRendering()).getChannelData(0)
  const buffer = new ArrayBuffer(rendered.length * 2)
  const pcm = new DataView(buffer)

  rendered.forEach((sample, index) => {
    const clipped = Math.max(-1, Math.min(1, sample))
    pcm.setInt16(index * 2, clipped < 0 ? clipped * 32768 : clipped * 32767, true)
  })

  return buffer
}

function permissionMessage(reason: unknown) {
  if (reason instanceof Error) {
    if (reason.name === 'NotAllowedError' || reason.name === 'SecurityError') {
      return 'Microphone access was blocked. Allow it in your browser, then try again.'
    }
    if (reason.name === 'NotFoundError' || reason.name === 'NotReadableError') {
      return 'The microphone is unavailable. Check your input device and try again.'
    }
  }
  return 'Could not start recording. Check your microphone and try again.'
}

export default function VoiceInput({ journeyId, patientName, doctorName, busy, onSubmit, onFallback, pausedByDialog }: VoiceInputProps) {
  const heading = useId()
  const session = useRef<Capture | null>(null)
  const [phase, setPhase] = useState<Phase>('ready')
  const [elapsed, setElapsed] = useState(0)
  const [transcript, setTranscript] = useState('')
  const [error, setError] = useState('')

  useEffect(() => () => {
    if (session.current) {
      cancelCapture(session.current)
      session.current = null
    }
  }, [])

  useEffect(() => {
    if (!pausedByDialog || !session.current || (phase !== 'recording' && phase !== 'permission')) return
    // A modal hides the microphone controls, including Stop recording.
    cancelCapture(session.current)
    session.current = null
    setPhase('ready')
    setError('Recording cancelled when the dialog opened. You can record again.')
  }, [pausedByDialog, phase])

  async function transcribe(recording: Blob, capture: Capture) {
    const { signal } = capture.controller
    setPhase('transcribing')

    try {
      const pcm = await pcmFromRecording(recording)
      if (signal.aborted) return

      const response = await fetch(`/api/transcribe?${new URLSearchParams({ id: journeyId })}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: pcm,
        signal,
      })
      if (!response.ok) {
        const reason = await response.json().catch(() => null)
        throw new Error(typeof reason?.detail === 'string' ? reason.detail : 'Transcription is unavailable. Please try again.')
      }
      const result = await response.json()
      if (typeof result?.text !== 'string' || !result.text.trim()) {
        throw new Error('We couldn’t hear a clear Hindi message. Try recording again.')
      }
      if (!signal.aborted) {
        setTranscript(result.text.trim())
        setPhase('review')
      }
    } catch (reason) {
      if (!signal.aborted) {
        const message = reason instanceof Error && reason.name === 'Error' ? reason.message : 'Could not transcribe the recording. Please try again.'
        setError(message)
        setPhase('ready')
      }
    } finally {
      if (session.current === capture) session.current = null
    }
  }

  async function startRecording() {
    if (busy || session.current) return
    setError('')
    setTranscript('')
    setElapsed(0)

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || typeof OfflineAudioContext === 'undefined') {
      setError('Microphone recording is unavailable in this browser. You can use the scripted call.')
      setPhase('ready')
      return
    }

    const capture: Capture = { controller: new AbortController() }
    const { signal } = capture.controller
    session.current = capture
    setPhase('permission')

    try {
      capture.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
      if (signal.aborted) {
        releaseMicrophone(capture)
        return
      }

      const recorder = new MediaRecorder(capture.stream)
      capture.recorder = recorder
      const chunks: Blob[] = []
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data)
      }
      recorder.onerror = () => {
        cancelCapture(capture)
        session.current = null
        setError('Recording stopped unexpectedly. Please try again.')
        setPhase('ready')
      }
      recorder.onstop = () => {
        releaseMicrophone(capture)
        if (!signal.aborted) void transcribe(new Blob(chunks, { type: recorder.mimeType }), capture)
      }

      recorder.start()
      const started = performance.now()
      capture.clock = window.setInterval(() => {
        setElapsed(Math.min(MAX_RECORD_SECONDS, Math.floor((performance.now() - started) / 1000)))
      }, 250)
      capture.stopTimer = window.setTimeout(() => stopRecording(), MAX_RECORD_SECONDS * 1000)
      setPhase('recording')
    } catch (reason) {
      if (signal.aborted) return
      cancelCapture(capture)
      session.current = null
      setError(permissionMessage(reason))
      setPhase('ready')
    }
  }

  function stopRecording() {
    const capture = session.current
    if (capture?.recorder?.state === 'recording') {
      capture.recorder.stop()
      releaseMicrophone(capture)
      setPhase('transcribing')
    }
  }

  function useScriptedCall() {
    if (busy) return
    if (session.current) {
      cancelCapture(session.current)
      session.current = null
    }
    onFallback()
  }

  return (
    <section className="voice-input" aria-labelledby={heading}>
      <div className="voice-input-heading">
        <span className="voice-input-icon"><Mic size={19} aria-hidden="true" /></span>
        <h3 id={heading}>{phase === 'review' ? 'Review your Hindi transcript' : `Speak in Hindi as ${patientName}`}</h3>
      </div>

      {phase === 'ready' && (
        <p>Use fictional details only. Saathi’s server transcribes the audio without saving the recording. Review the text before sending it.</p>
      )}
      {phase === 'permission' &&
        <Progress label="Waiting for microphone access…" hints={['Allow microphone access in your browser to start recording.']}/>}
      {phase === 'recording' && (
        <>
          <div className="voice-input-recording">
            <p role="status"><span aria-hidden="true" /> Recording · Stops automatically after 24 seconds</p>
            <time aria-hidden="true">0:{String(elapsed).padStart(2, '0')} / 0:24</time>
          </div>
          <progress className="recording-time" value={elapsed} max={MAX_RECORD_SECONDS} aria-label="Recording time"
            aria-valuetext={`${elapsed} of ${MAX_RECORD_SECONDS} seconds`}/>
        </>
      )}
      {phase === 'transcribing' &&
        <Progress label="Transcribing your Hindi message…" hints={[
          'The first recording can take longer while the speech model loads.',
          'You can review and edit the transcript before sending it.',
        ]}/>}
      {phase === 'review' && (
        <>
          <label htmlFor="draft">Check for misheard words. You can edit the text or record again.</label>
          <textarea id="draft" className="voice-input-transcript" lang="hi" value={transcript}
            onChange={event => setTranscript(event.target.value)} rows={4} maxLength={1000} disabled={busy}/>
        </>
      )}
      {error && <p className="voice-input-error" role="alert">{error}</p>}

      <div className="action-row voice-input-actions">
        {phase === 'ready' && (
          <button className="primary" onClick={startRecording} disabled={busy}><Mic size={16} aria-hidden="true" /> Start recording</button>
        )}
        {phase === 'recording' && (
          <button className="outline" onClick={stopRecording}><Square size={15} aria-hidden="true" /> Stop recording</button>
        )}
        {phase === 'review' && (
          <>
            <button className="primary" onClick={() => onSubmit(transcript.trim())} disabled={busy || !transcript.trim()}>
              Send to {doctorName} <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button className="outline" onClick={startRecording} disabled={busy}><RotateCcw size={16} aria-hidden="true" /> Record again</button>
          </>
        )}
        <button className="link" onClick={useScriptedCall} disabled={busy}>Use scripted call</button>
      </div>
    </section>
  )
}
