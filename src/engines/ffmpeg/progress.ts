/** Turns what ffmpeg reports into a percentage that only goes forwards. */
export function createProgress(duration: number | null, onProgress: (percent: number) => void) {
  let percent = 0
  let timed = false

  /** Returns whether the time made sense. */
  function at(seconds: number): boolean {
    // The core sometimes reports nonsense, such as a huge negative or far-future time.
    if (!duration || !(seconds >= 0 && seconds <= duration * 2)) return false
    const next = Math.min(99, Math.floor((seconds / duration) * 100))
    if (next > percent) onProgress((percent = next))
    return true
  }

  return {
    /** A progress event's `time`, in microseconds. */
    time(microseconds: number) {
      if (at(microseconds / 1e6)) timed = true
    },
    /** A log line, for as long as no progress event has said anything usable. */
    line(line: string) {
      const match = /\btime=\s*(\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(line)
      if (match && !timed) at(Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]))
    },
  }
}
