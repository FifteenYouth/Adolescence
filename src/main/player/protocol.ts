export type Message = {
  event: string
  name?: string
  data?: unknown
  reason?: string
  args?: string[]
  request_id?: number
  error?: string
  text?: string
}
export class Lines {
  private buffer = ''
  read(chunk: string, emit: (message: Message) => void) {
    this.buffer += chunk
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop()!
    for (const line of lines) {
      if (!line.trim()) continue
      const value = JSON.parse(line)
      if (value && typeof value === 'object') emit(value)
    }
  }
}
export function encode(command: unknown[], request_id?: number) {
  return JSON.stringify({ command, request_id }) + '\n'
}

// Keep resume, keyboard navigation, short corrections and the end of a title precise.
export function seekMode(time: number, target: number, duration: number, scrub = false) {
  return scrub && Math.abs(target - time) >= 20 && target >= 10 && target < duration - 3
    ? 'absolute+keyframes'
    : 'absolute+exact'
}

type Report = (event: string, time: number, paused: boolean) => Promise<void>
export class Progress {
  private timer?: NodeJS.Timeout
  private sequence = 0
  private queue = Promise.resolve()
  constructor(
    private report: Report | undefined,
    private read: () => { time: number; status: string },
    private sync?: (failed: boolean) => void,
  ) {}
  private send(event: string) {
    if (!this.report) return
    const { time, status } = this.read()
    const sequence = ++this.sequence
    this.queue = this.queue.then(async () => {
      // A busy seek slider can enqueue many positions during a network outage.
      if (!this.timer && event !== 'start' && sequence < this.sequence - 1) return
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await this.report!(event, time, status === 'paused')
          this.sync?.(false)
          return
        } catch {
          // Do not let stale heartbeats delay a final stop report.
          if (attempt === 2 || (!this.timer && event !== 'stop')) {
            this.sync?.(true)
            return
          }
          await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt))
        }
      }
    })
  }
  start() {
    if (this.timer || !this.report) return
    this.send('start')
    this.timer = setInterval(() => this.send('timeupdate'), 10_000)
  }
  update(event: string) {
    if (this.timer) this.send(event)
  }
  stop() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = undefined
      this.send('stop')
    }
    return this.queue
  }
}
