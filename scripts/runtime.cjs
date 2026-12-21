const { existsSync, mkdirSync } = require('node:fs')
const { resolve, dirname } = require('node:path')
const version = require('../package.json').devDependencies.electron
const runtime = 'D:/Program/Adolescence-Runtime/electron-v' + version
const branded = runtime + '/Adolescence.exe'
const shared = existsSync(branded) ? branded : runtime + '/electron.exe'
const sharedMpv = 'D:/Program/Adolescence-Runtime/mpv/mpv.exe'
const temp = resolve(__dirname, '../.cache/tmp')
mkdirSync(temp, { recursive: true })
process.env.TMP = process.env.TEMP = temp
if (!process.env.ELECTRON_EXEC_PATH && existsSync(shared)) process.env.ELECTRON_EXEC_PATH = shared
if (!process.env.MPV_EXEC_PATH && existsSync(sharedMpv)) process.env.MPV_EXEC_PATH = sharedMpv
if (process.env.ELECTRON_EXEC_PATH)
  process.env.ELECTRON_OVERRIDE_DIST_PATH = dirname(process.env.ELECTRON_EXEC_PATH)
module.exports = process.env.ELECTRON_EXEC_PATH || require('electron')
if (require.main === module) {
  const child = require('node:child_process').spawn(module.exports, ['.'], { stdio: 'inherit' })
  child.once('exit', (code) => {
    process.exitCode = code ?? 1
  })
}
