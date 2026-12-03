#!/bin/sh
# Standalone installer for the native texfolia CLI.
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/texfolia/texfolia/main/scripts/install.sh | sh
# Environment variables:
#   TEXFOLIA_VERSION     Specific tag/version to install (default: latest release)
#   TEXFOLIA_INSTALL_DIR Destination directory (default: $HOME/.local/bin)
set -eu

REPO="texfolia/texfolia"
INSTALL_DIR="${TEXFOLIA_INSTALL_DIR:-$HOME/.local/bin}"

detect_target() {
  os="$(uname -s)"
  arch="$(uname -m)"

  case "$arch" in
    x86_64 | amd64) arch="x86_64" ;;
    arm64 | aarch64) arch="aarch64" ;;
    *)
      echo "texfolia: unsupported architecture: $arch" >&2
      exit 1
      ;;
  esac

  case "$os" in
    Darwin)
      echo "${arch}-apple-darwin"
      ;;
    Linux)
      abi="gnu"
      if [ -f /etc/alpine-release ] || ls /lib/ld-musl-*.so.1 >/dev/null 2>&1; then
        abi="musl"
      elif command -v ldd >/dev/null 2>&1 && ldd --version 2>&1 | grep -qi musl; then
        abi="musl"
      fi
      echo "${arch}-unknown-linux-${abi}"
      ;;
    *)
      echo "texfolia: unsupported OS: $os" >&2
      exit 1
      ;;
  esac
}

TARGET="$(detect_target)"
ARCHIVE="texfolia-${TARGET}.tar.gz"

if [ -n "${TEXFOLIA_VERSION:-}" ]; then
  BASE_URL="https://github.com/${REPO}/releases/download/${TEXFOLIA_VERSION}"
else
  BASE_URL="https://github.com/${REPO}/releases/latest/download"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "Downloading ${ARCHIVE}..."
curl -fsSL "${BASE_URL}/${ARCHIVE}" -o "${TMP_DIR}/${ARCHIVE}"

if curl -fsSL "${BASE_URL}/SHA256SUMS.txt" -o "${TMP_DIR}/SHA256SUMS.txt" 2>/dev/null; then
  expected="$(awk -v file="$ARCHIVE" '$2 == file { print $1 }' "${TMP_DIR}/SHA256SUMS.txt")"
  if [ -n "$expected" ]; then
    if command -v sha256sum >/dev/null 2>&1; then
      actual="$(sha256sum "${TMP_DIR}/${ARCHIVE}" | awk '{ print $1 }')"
    elif command -v shasum >/dev/null 2>&1; then
      actual="$(shasum -a 256 "${TMP_DIR}/${ARCHIVE}" | awk '{ print $1 }')"
    else
      actual=""
    fi
    if [ -n "$actual" ] && [ "$actual" != "$expected" ]; then
      echo "texfolia: checksum mismatch for ${ARCHIVE}" >&2
      exit 1
    fi
  fi
fi

tar -xzf "${TMP_DIR}/${ARCHIVE}" -C "${TMP_DIR}"
mkdir -p "${INSTALL_DIR}"
install -m 755 "${TMP_DIR}/texfolia" "${INSTALL_DIR}/texfolia"

echo "Installed texfolia to ${INSTALL_DIR}/texfolia"
case ":${PATH}:" in
  *":${INSTALL_DIR}:"*) ;;
  *)
    echo "Add ${INSTALL_DIR} to your PATH to run 'texfolia' directly:"
    echo "  export PATH=\"${INSTALL_DIR}:\$PATH\""
    ;;
esac
