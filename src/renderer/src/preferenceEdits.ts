import type { Preferences } from '../../shared/preferences'

type Patch = Partial<Preferences>
type Edit = Preferences | ((current: Preferences) => Preferences)

// Keep just the user's changed fields. A pending save must not undo a newer
// selection, an imported profile or a change made in another settings panel.
export class PreferenceEdits {
  private queued: Patch = {}
  private inFlight?: Patch
  private task?: Promise<void>
  private failures = 0
  private revision = 0
  constructor(
    private confirmed: Preferences,
    private save: (patch: Patch) => Promise<Preferences>,
    private changed: (value: Preferences, saving: boolean) => void,
    private failed: (message: string) => void,
  ) {}

  get value(): Preferences {
    return { ...this.confirmed, ...this.inFlight, ...this.queued }
  }

  receive(saved: Preferences) {
    this.revision++
    this.confirmed = saved
    this.changed(this.value, !!this.task)
  }

  edit(update: Edit) {
    const previous = this.value
    const next = typeof update === 'function' ? update(previous) : update
    const patch = Object.fromEntries(Object.entries(next).filter(([key, value]) =>
      !Object.is(previous[key as keyof Preferences], value))) as Patch
    if (!Object.keys(patch).length) return
    Object.assign(this.queued, patch)
    if (!this.task) {
      this.task = Promise.resolve().then(async () => {
        while (Object.keys(this.queued).length) {
          this.inFlight = this.queued
          this.queued = {}
          const revision = this.revision
          try {
            const saved = await this.save(this.inFlight)
            // Main publishes a committed snapshot for this write as well. If another
            // notification has since arrived, never rewind it with a delayed IPC reply.
            if (revision === this.revision) this.confirmed = saved
          } catch (e) {
            this.failures++
            this.failed(e instanceof Error ? e.message : '设置未保存，请重试。')
          }
          this.inFlight = undefined
          this.changed(this.value, true)
        }
        this.task = undefined
        this.changed(this.value, false)
      })
    }
    this.changed(this.value, true)
  }

  async flush() {
    const failures = this.failures
    while (this.task) await this.task
    return this.failures === failures
  }
}
