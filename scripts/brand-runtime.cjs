// Stamp a separate Windows development host. Keep Electron's original files intact.
const fs = require('node:fs')
const { join, resolve } = require('node:path')
const pkg = require('../package.json')
const root = resolve(__dirname, '..')
const icon = join(root, 'prototype/assets/adolescence.ico')
const version = pkg.devDependencies.electron
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Expected a pinned Electron version.')
const dir = join('D:/Program/Adolescence-Runtime', 'electron-v' + version)
const dest = join(dir, 'Adolescence.exe')

function makeHost() {
  const { NtExecutable, NtExecutableResource, Data, Resource } = require('resedit')
  const original = join(dir, 'electron.exe')
  const exe = NtExecutable.from(fs.readFileSync(original), { ignoreCert: true })
  const resources = NtExecutableResource.from(exe)
  const entries = resources.entries
  const icons = Data.IconFile.from(fs.readFileSync(icon)).icons.map((i) => i.data)
  const [group] = Resource.IconGroupEntry.fromEntries(entries)
  Resource.IconGroupEntry.replaceIconsForResource(entries, group.id, group.lang, icons)
  const [info] = Resource.VersionInfo.fromEntries(entries)
  for (const locale of info.getAllLanguagesForStringValues()) {
    info.setStringValues(locale, {
      FileDescription: pkg.productName,
      ProductName: pkg.productName,
      InternalName: pkg.productName,
      OriginalFilename: 'Adolescence.exe',
    })
  }
  info.outputToResourceEntries(entries)
  resources.outputResource(exe)
  const temp = dest + '.' + process.pid + '.tmp'
  fs.writeFileSync(temp, Buffer.from(exe.generate()), { flag: 'wx' })
  try {
    fs.renameSync(temp, dest)
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
  console.log('Development host:', dest)
}

if (process.versions.electron) {
  const { app, shell } = require('electron')
  app.setPath('userData', join(root, '.cache/tmp'))
  app
    .whenReady()
    .then(() => {
      const shortcut = join(root, 'Adolescence.lnk')
      const ok = shell.writeShortcutLink(shortcut, 'create', {
        target: dest,
        args: '"' + root + '"',
        cwd: root,
        icon,
        iconIndex: 0,
        description: pkg.productName,
        appUserModelId: pkg.appId,
      })
      if (!ok || shell.readShortcutLink(shortcut).target !== dest)
        throw Error('Failed to create shortcut.')
      console.log('Shortcut:', shortcut)
      app.exit()
    })
    .catch((e) => {
      console.error(e)
      app.exit(1)
    })
} else {
  fs.mkdirSync(join(root, '.cache/tmp'), { recursive: true })
  makeHost()
  require('node:child_process').execFileSync(dest, [__filename], { cwd: root, stdio: 'inherit' })
}
