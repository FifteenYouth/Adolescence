export type Message = {
  event: string
  name?: string
  data?: unknown
  reason?: string
  args?: string[]
  request_id?: number
  error?: string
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

type Report = (event: string, time: number, paused: boolean) => Promise<void>
export class Progress {
  private timer?: NodeJS.Timeout
  private queue = Promise.resolve()
  constructor(
    private report: Report | undefined,
    private read: () => { time: number; status: string },
  ) {}
  private send(event: string) {
    if (!this.report) return
    const { time, status } = this.read()
    this.queue = this.queue.then(() => this.report!(event, time, status === 'paused')).catch(() => {})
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
