$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$cache = Join-Path $root '.cache'
$env:TMP = $env:TEMP = Join-Path $cache 'tmp'
$env:ELECTRON_CACHE = $env:electron_config_cache = Join-Path $cache 'electron'
$env:ELECTRON_BUILDER_CACHE = Join-Path $cache 'builder'
$env:COREPACK_HOME = Join-Path $cache 'corepack'
$env:npm_config_cache = Join-Path $cache 'npm'
$env:PNPM_HOME = Join-Path $cache 'pnpm-home'
$env:XDG_CACHE_HOME = Join-Path $cache 'xdg'
$env:XDG_STATE_HOME = Join-Path $cache 'state'
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
