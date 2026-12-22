param(
  [ValidateSet("register", "unregister")]
  [string]$Action = "register",
  [string]$ExePath = ""
)
$ErrorActionPreference = "Stop"
$exts = @(".mkv", ".mp4", ".mov", ".m4v", ".avi", ".wmv", ".flv", ".webm", ".ts", ".m2ts", ".mpg", ".mpeg", ".rmvb", ".ogv")
$base = "HKCU:\Software\Classes"
$progId = "Adolescence.Video"
if ($Action -eq "unregister") {
  if (Test-Path "$base\$progId") { Remove-Item -Path "$base\$progId" -Recurse -Force }
  foreach ($ext in $exts) {
    $ow = "$base\$ext\OpenWithProgids"
    if (Test-Path $ow) { Remove-ItemProperty -Path $ow -Name $progId -ErrorAction SilentlyContinue }
  }
  Write-Output "Unregistered Adolescence file associations (HKCU)."
  exit 0
}
if (-not $ExePath -or -not (Test-Path $ExePath)) {
  throw "Please pass a valid -ExePath pointing to Adolescence.exe"
}
$resolved = (Resolve-Path $ExePath).Path
New-Item -Path "$base\$progId" -Force | Out-Null
Set-ItemProperty -Path "$base\$progId" -Name "(Default)" -Value "Adolescence Video"
New-Item -Path "$base\$progId\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "$base\$progId\DefaultIcon" -Name "(Default)" -Value "`"$resolved`",0"
New-Item -Path "$base\$progId\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$base\$progId\shell\open\command" -Name "(Default)" -Value "`"$resolved`" `"%1`""
foreach ($ext in $exts) {
  $ow = "$base\$ext\OpenWithProgids"
  New-Item -Path $ow -Force | Out-Null
  New-ItemProperty -Path $ow -Name $progId -PropertyType None -Force | Out-Null
}
Write-Output "Registered Adolescence file associations in HKCU (no admin required)."