/*
 * Speech to text with the browser's own recognition (Chrome, Edge, Safari).
 * Nothing goes through our backend: Chrome sends the audio to Google's speech
 * service, Safari recognises on the device. Browsers without it (Firefox) get
 * `supported: false`, and the caller hides its microphone button.
 */
import { useEffect, useRef, useState } from 'react'

/** The part of the Web Speech API this hook uses; TypeScript's DOM types do not include it. */
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((event: RecognitionResultEvent) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

interface RecognitionResultEvent {
  resultIndex: number
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
}

type RecognitionConstructor = new () => Recognition

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null
  // Brave has the API but no speech service behind it: every attempt fails with `network`.
  if ('brave' in navigator) return null
  const w = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Words for a recognition error, by the browser's error code. */
function speechError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'The microphone is blocked. Allow it for this site to ask by voice.'
    case 'no-speech':
      return 'Didn’t catch that. Tap the microphone and ask again.'
    case 'audio-capture':
      return 'No microphone found.'
    case 'network':
      // Online but no speech service: browsers built on Chromium without Google's (Opera, Vivaldi and others).
      return navigator.onLine
        ? 'Voice doesn’t work in this browser. Type your question, or use Chrome, Edge or Safari.'
        : 'Voice needs a connection. Type your question instead.'
    default:
      return 'Voice stopped. Tap the microphone and try again.'
  }
}

interface SpeechInputOptions {
  /** Called as words come in (`final` false), then once with the whole question (`final` true). */
  onText: (text: string, final: boolean) => void
}

/**
 * One question by voice: `start()` listens until the speaker pauses, passing
 * the words to `onText` as they are recognised.
 */
export function useSpeechInput({ onText }: SpeechInputOptions) {
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Set when the browser has the API but no service answers it, so the button goes away.
  const [broken, setBroken] = useState(false)
  const recognition = useRef<Recognition | null>(null)
  // The latest callback, so a recognition started earlier calls the current one.
  const onTextRef = useRef(onText)
  useEffect(() => {
    onTextRef.current = onText
  })

  // Stop listening when the view goes away.
  useEffect(() => () => recognition.current?.abort(), [])

  const Ctor = recognitionConstructor()

  function start(): void {
    if (!Ctor || recognition.current) return
    window.speechSynthesis?.cancel() // do not record an answer being read out
    const rec = new Ctor()
    rec.lang = 'en-IN' // players' names are recognised better than with en-US
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1
    rec.onresult = (event) => {
      let text = ''
      let final = false
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i]![0].transcript
        final = event.results[i]!.isFinal
      }
      onTextRef.current(text.trim(), final)
    }
    rec.onerror = (event) => {
      // `aborted` is our own stop; nothing to tell the fan.
      if (event.error === 'aborted') return
      setError(speechError(event.error))
      if (event.error === 'network' && navigator.onLine) setBroken(true)
    }
    rec.onend = () => {
      recognition.current = null
      setListening(false)
    }
    setError(null)
    recognition.current = rec
    setListening(true)
    rec.start()
  }

  function stop(): void {
    recognition.current?.stop()
  }

  return { supported: Ctor !== null && !broken, listening, error, start, stop, clearError: () => setError(null) }
}

/** Reads `text` aloud in the same voice language, if the browser can speak. */
export function speak(text: string): void {
  if (typeof window === 'undefined' || !window.speechSynthesis) return
  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'en-IN'
  window.speechSynthesis.speak(utterance)
}
