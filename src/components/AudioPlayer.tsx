import { useEffect, useRef, useState } from 'react'
import styles from './AudioPlayer.module.css'
import { revokeLater } from './lateRevoke'

/** Whether a result is sound alone. */
export const isSound = (blob: Blob) => blob.type.startsWith('audio/')

/** The type alone says too little about an .ogg: its sound here is always Opus. */
const playable = (type: string) =>
  document
    .createElement('audio')
    .canPlayType(type === 'audio/ogg' ? 'audio/ogg; codecs=opus' : type) !== ''

/** Plays a finished audio file, or says that this browser can't. */
export function AudioPlayer({ blob, name }: { blob: Blob; name: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [broken, setBroken] = useState(() => !playable(blob.type))

  useEffect(() => {
    const el = audio.current
    if (!el || broken) return
    const url = URL.createObjectURL(blob)
    el.src = url
    return () => {
      el.removeAttribute('src')
      // Stops its pending reads, which would fail once the URL is gone.
      el.load()
      revokeLater(url)
    }
  }, [blob, broken])

  return (
    <div className={styles.player}>
      {broken ? (
        <p className={styles.missing}>Preview not supported in this browser</p>
      ) : (
        <audio
          ref={audio}
          controls
          preload="metadata"
          aria-label={name}
          onError={() => setBroken(true)}
        />
      )}
    </div>
  )
}
