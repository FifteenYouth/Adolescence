import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { safeStorage } from 'electron'
import type { Account, Endpoint, Session } from '../shared/types'
import { UserError } from './utils'

export type Server = Account & Endpoint & { userId: string; token: string; allowBadCert: false }
type Store = { deviceId: string; servers: Server[]; activeServerId: string | null }

export class Accounts {
  private writing = false
  private constructor(
    private file: string,
    private data: Store,
  ) {}
  static async open(file: string) {
    if (!(await safeStorage.isAsyncEncryptionAvailable()))
      throw new UserError('Windows 凭据加密不可用，已停止读取账号。')
    if (!existsSync(file))
      return new Accounts(file, { deviceId: randomUUID(), servers: [], activeServerId: null })
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(readFileSync(file))
    const accounts = new Accounts(file, JSON.parse(result))
    if (shouldReEncrypt) await accounts.commit(accounts.data)
    return accounts
  }
  private async commit(data: Store) {
    if (this.writing) throw new UserError('正在保存另一项账号变更，请稍后重试。')
    this.writing = true
    try {
      writeFileSync(this.file + '.tmp', await safeStorage.encryptStringAsync(JSON.stringify(data)))
      renameSync(this.file + '.tmp', this.file)
      this.data = data
      return this.session()
    } finally {
      this.writing = false
    }
  }
  get deviceId() {
    return this.data.deviceId
  }
  get active() {
    const server = this.data.servers.find((s) => s.id === this.data.activeServerId)
    if (!server) throw new UserError('请先连接 Emby 服务器。')
    return server
  }
  session(): Session {
    return {
      servers: this.data.servers.map(({ id, name, username, url }) => ({
        id, name, username, host: new URL(url).host,
      })),
      activeServerId: this.data.activeServerId,
    }
  }
  save(server: Omit<Server, 'id'>) {
    const existing = this.data.servers.find((s) => s.url === server.url && s.userId === server.userId)
    const id = existing?.id ?? randomUUID()
    return this.commit({
      ...this.data,
      activeServerId: id,
      servers: [{ ...server, id }, ...this.data.servers.filter((s) => s.id !== id)],
    })
  }
  async select(id: string, verify: (server: Server) => Promise<void>) {
    const server = this.data.servers.find(s => s.id === id)
    if (!server) throw new UserError('服务器不存在。')
    await verify(server)
    if (!this.data.servers.includes(server)) throw new UserError('账号已更改，请重新选择。')
    if (id === this.data.activeServerId) return this.session()
    return this.commit({ ...this.data, activeServerId: id })
  }
  remove(id: string) {
    const servers = this.data.servers.filter((s) => s.id !== id)
    return this.commit({
      ...this.data,
      servers,
      activeServerId:
        this.data.activeServerId === id ? (servers[0]?.id ?? null) : this.data.activeServerId,
    })
  }
}
