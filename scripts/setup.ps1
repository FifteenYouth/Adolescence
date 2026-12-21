$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\env.ps1"

function Get-VerifiedArchive([string]$Url, [string]$File, [string]$Sha256) {
    if ($Sha256 -notmatch '^[A-Fa-f0-9]{64}$') { throw 'Missing SHA-256 digest.' }
    if ((Test-Path -LiteralPath $File) -and ((Get-FileHash -LiteralPath $File).Hash -eq $Sha256)) { return }
    curl.exe -fLsS --retry 2 $Url -o $File
    if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $File).Hash -ne $Sha256) { throw "Download failed or digest mismatch: $File" }
}

pnpm.cmd install --frozen-lockfile --ignore-scripts
if ($LASTEXITCODE) { throw 'pnpm install failed.' }
$version = (Get-Content package.json -Raw | ConvertFrom-Json).devDependencies.electron
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Pin the Electron version first.' }
$runtime = "D:\Program\Adolescence-Runtime\electron-v$version"
if (-not (Test-Path -LiteralPath "$runtime\electron.exe")) {
    $file = "electron-v$version-win32-x64.zip"
    $digest = (Get-Content node_modules\electron\checksums.json -Raw | ConvertFrom-Json).$file
    Get-VerifiedArchive "https://github.com/electron/electron/releases/download/v$version/$file" "$cache\electron-win.zip" $digest
    New-Item -ItemType Directory -Path $runtime -Force | Out-Null
    tar.exe -xf "$cache\electron-win.zip" -C $runtime
    if ($LASTEXITCODE) { throw 'Electron installation failed.' }
}
if (-not (Test-Path resources\mpv\mpv.exe)) {
    $release = Invoke-RestMethod 'https://api.github.com/repos/mpv-player/mpv/releases/tags/git-release'
    $asset = $release.assets | Where-Object { $_.name -like 'mpv-*-x86_64-w64-mingw32-full.zip' } | Select-Object -First 1
    if (-not $asset -or $asset.browser_download_url -notlike 'https://github.com/mpv-player/mpv/releases/download/git-release/*') { throw 'Missing official mpv build.' }
    Get-VerifiedArchive $asset.browser_download_url "$cache\mpv.zip" ($asset.digest -replace '^sha256:', '')
    New-Item -ItemType Directory -Path resources\mpv -Force | Out-Null
    tar.exe -xf "$cache\mpv.zip" -C resources\mpv
    if ($LASTEXITCODE -or -not (Test-Path resources\mpv\mpv.exe)) { throw 'mpv installation failed.' }
}
$sharedMpv = 'D:\Program\Adolescence-Runtime\mpv'
if ((Test-Path -LiteralPath 'resources\mpv\mpv.exe') -and -not (Test-Path -LiteralPath "$sharedMpv\mpv.exe")) {
    New-Item -ItemType Directory -Path $sharedMpv -Force | Out-Null
    Copy-Item resources\mpv\* "$sharedMpv\" -Recurse -Force
}
pnpm.cmd icon
if ($LASTEXITCODE) { throw 'Development icon setup failed.' }
pnpm.cmd build
if ($LASTEXITCODE) { throw 'Build failed.' }
