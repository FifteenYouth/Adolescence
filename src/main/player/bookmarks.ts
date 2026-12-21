import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { z } from 'zod'
import type { Bookmark } from '../../shared/types'

const maxPerItem = 100
const maxTotal = 1000

const bookmarkSchema = z.object({
  id: z.string().min(1),
  itemKey: z.string().min(1),
  time: z.number().finite().min(0),
  note: z.string(),
  createdAt: z.string().min(1),
})

const addInputSchema = z.object({
  itemKey: z.string().trim().min(1),
  time: z.number().finite().min(0),
  note: z.string(),
})

function createdTime(iso: string) {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

function writeAtomic(path: string, data: string) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.tmp'
  writeFileSync(tmp, data)
  renameSync(tmp, path)
}

export class BookmarkStore {
  private items: Bookmark[] = []

  constructor(private path: string) {
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8'))
      if (!Array.isArray(raw)) return
      for (const entry of raw) {
        const parsed = bookmarkSchema.safeParse(entry)
        if (parsed.success) this.items.push(parsed.data)
      }
    } catch {
      this.items = []
    }
  }

  list(itemKey: string): Bookmark[] {
    return this.items
      .filter((item) => item.itemKey === itemKey)
      .sort((a, b) => a.time - b.time)
      .map((item) => ({ ...item }))
  }

  add(input: { itemKey: string; time: number; note: string }): Bookmark {
    const parsed = addInputSchema.parse(input)
    const bookmark: Bookmark = {
      id: randomUUID(),
      itemKey: parsed.itemKey,
      time: parsed.time,
      note: parsed.note,
      createdAt: new Date().toISOString(),
    }
    this.items.push(bookmark)
    this.pruneItem(bookmark.itemKey)
    this.pruneTotal()
    this.persist()
    return { ...bookmark }
  }

  remove(id: string): void {
    const next = this.items.filter((item) => item.id !== id)
    if (next.length === this.items.length) return
    this.items = next
    this.persist()
  }

  private pruneItem(itemKey: string) {
    const matches = this.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.itemKey === itemKey)
    if (matches.length <= maxPerItem) return
    matches.sort(
      (a, b) => createdTime(a.item.createdAt) - createdTime(b.item.createdAt) || a.index - b.index,
    )
    const drop = new Set(matches.slice(0, matches.length - maxPerItem).map(({ index }) => index))
    this.items = this.items.filter((_, index) => !drop.has(index))
  }

  private pruneTotal() {
    if (this.items.length <= maxTotal) return
    const ranked = this.items.map((item, index) => ({ item, index }))
    ranked.sort(
      (a, b) => createdTime(a.item.createdAt) - createdTime(b.item.createdAt) || a.index - b.index,
    )
    const drop = new Set(ranked.slice(0, ranked.length - maxTotal).map(({ index }) => index))
    this.items = this.items.filter((_, index) => !drop.has(index))
  }

  private persist() {
    writeAtomic(this.path, JSON.stringify(this.items, null, 2))
  }
}
