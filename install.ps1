# Installs mihrab on Windows, and updates it. In PowerShell:
#
#   irm https://raw.githubusercontent.com/MihrabHQ/mihrab-cli/main/install.ps1 | iex
#
# It goes to %LOCALAPPDATA%\Programs\mihrab, and that folder on your Path.
# MIHRAB_DIR names another folder.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # Windows PowerShell downloads many times slower while it draws
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $releases = 'https://github.com/MihrabHQ/mihrab-cli/releases/latest/download'
  $file = 'mihrab-windows-x64.exe'
  $dir = if ($env:MIHRAB_DIR) { $env:MIHRAB_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\mihrab' }
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'mihrab needs a 64-bit Windows.' }

  # A program that was just downloaded and run is held for a moment by whatever
  # looks through new files (Windows' own virus scanner): asked again for ten seconds.
  $move = {
    param($from, $to)
    for ($try = 1; ; $try++) {
      try { Move-Item $from $to -Force; return } catch { if ($try -ge 20) { throw } }
      Start-Sleep -Milliseconds 500
    }
  }

  New-Item -ItemType Directory -Force $dir | Out-Null
  $exe = Join-Path $dir 'mihrab.exe'
  $new = Join-Path $dir "new-$PID.exe"
  try {
    Write-Host "Downloading $file ..."
    $sums = (New-Object Net.WebClient).DownloadString("$releases/SHA256SUMS.txt")
    Invoke-WebRequest "$releases/$file" -OutFile $new -UseBasicParsing
    if ($sums -notmatch "(?m)^([0-9a-f]{64}) [ *]$([regex]::Escape($file))\s*$") { throw "The newest release has no $file." }
    if ((Get-FileHash $new -Algorithm SHA256).Hash -ne $Matches[1]) { throw 'The download is not whole: its checksum is not the one in the release.' }
    $version = & $new --version
    if ($LASTEXITCODE -ne 0) { throw 'It does not run on this machine.' }
    # Windows does not let go of a program that is running, but lets it be renamed.
    if (Test-Path $exe) {
      Remove-Item "$exe.old" -Force -ErrorAction SilentlyContinue
      & $move $exe "$exe.old"
    }
    try {
      & $move $new $exe
    } catch {
      # Never without a program: the one that was there goes back.
      if (Test-Path "$exe.old") { & $move "$exe.old" $exe }
      throw
    }
    for ($try = 1; (Test-Path "$exe.old") -and $try -le 10; $try++) {
      if ($try -gt 1) { Start-Sleep -Milliseconds 300 }
      Remove-Item "$exe.old" -Force -ErrorAction SilentlyContinue
    }
  } finally {
    Remove-Item $new -Force -ErrorAction SilentlyContinue
  }

  $path = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (($path -split ';') -notcontains $dir) {
    [Environment]::SetEnvironmentVariable('Path', (@($path, $dir) | Where-Object { $_ }) -join ';', 'User')
  }
  if (($env:Path -split ';') -notcontains $dir) { $env:Path = "$env:Path;$dir" }
  Write-Host "Installed mihrab $version in $dir"
  Write-Host ''
  Write-Host 'Set your city:  mihrab init'
  Write-Host 'Update it:      the same line as now, again'
}
