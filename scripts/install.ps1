# Standalone Windows installer for the native texfolia CLI.
# Usage:
#   irm https://raw.githubusercontent.com/texfolia/texfolia/main/scripts/install.ps1 | iex
$ErrorActionPreference = "Stop"

$Repo = "texfolia/texfolia"
$InstallDir = if ($env:TEXFOLIA_INSTALL_DIR) { $env:TEXFOLIA_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "texfolia\bin" }

$Arch = switch ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture) {
  "X64" { "x86_64" }
  "Arm64" { "aarch64" }
  default { throw "Unsupported architecture: $_" }
}

$Target = "$Arch-pc-windows-msvc"
$Archive = "texfolia-$Target.zip"

$BaseUrl = if ($env:TEXFOLIA_VERSION) {
  "https://github.com/$Repo/releases/download/$($env:TEXFOLIA_VERSION)"
} else {
  "https://github.com/$Repo/releases/latest/download"
}

$TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("texfolia-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null

try {
  $ArchivePath = Join-Path $TmpDir $Archive
  Write-Host "Downloading $Archive..."
  Invoke-WebRequest -Uri "$BaseUrl/$Archive" -OutFile $ArchivePath

  try {
    $SumsPath = Join-Path $TmpDir "SHA256SUMS.txt"
    Invoke-WebRequest -Uri "$BaseUrl/SHA256SUMS.txt" -OutFile $SumsPath
    $Match = Select-String -Path $SumsPath -Pattern "([0-9a-fA-F]{64})\s+$([regex]::Escape($Archive))$"
    if ($Match) {
      $Expected = $Match.Matches[0].Groups[1].Value.ToLowerInvariant()
      $Actual = (Get-FileHash -Path $ArchivePath -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($Actual -ne $Expected) {
        throw "Checksum mismatch for $Archive"
      }
    }
  } catch {
    # Ignore missing checksum file on older releases; rethrow checksum mismatch.
    if ($_.Exception.Message -like "Checksum mismatch*") { throw }
  }

  Expand-Archive -Path $ArchivePath -DestinationPath $TmpDir -Force
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  Copy-Item -Path (Join-Path $TmpDir "texfolia.exe") -Destination (Join-Path $InstallDir "texfolia.exe") -Force

  $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not ($UserPath -split ";" | Where-Object { $_ -eq $InstallDir })) {
    $NewPath = if ($UserPath) { "$UserPath;$InstallDir" } else { $InstallDir }
    [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
    Write-Host "Added $InstallDir to your user PATH. Restart your terminal to use 'texfolia'."
  }

  Write-Host "Installed texfolia to $(Join-Path $InstallDir 'texfolia.exe')"
} finally {
  Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
}
