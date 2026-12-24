#!/bin/sh
# Installs mihrab on Linux or macOS, and updates it:
#
#   curl -fsSL https://raw.githubusercontent.com/MihrabHQ/mihrab-cli/main/install.sh | sh
#
# As root it goes to /usr/local/bin, otherwise to ~/.local/bin; MIHRAB_DIR names
# another folder. To remove it: the same line, ending in `| sh -s -- uninstall`.
set -eu

main() {
  releases=https://github.com/MihrabHQ/mihrab-cli/releases
  if [ "$(id -u)" = 0 ]; then dir=${MIHRAB_DIR:-/usr/local/bin}; else dir=${MIHRAB_DIR:-$HOME/.local/bin}; fi

  case ${1:-} in
    '') ;;
    uninstall)
      [ -f "$dir/mihrab" ] || stop "there is no mihrab in $dir"
      rm -f "$dir/mihrab"
      echo "Removed $dir/mihrab. Your settings are kept in ${XDG_CONFIG_HOME:-$HOME/.config}/mihrab"
      return ;;
    *) stop "it takes nothing, or: uninstall" ;;
  esac

  case $(uname -m) in
    x86_64 | amd64) cpu=x64 ;;
    aarch64 | arm64) cpu=arm64 ;;
    *) stop "there is no mihrab for $(uname -m): it needs a 64-bit Intel, AMD or ARM system" ;;
  esac
  case $(uname -s) in
    Linux)
      file=mihrab-linux-$cpu
      # Alpine and the like have another C library.
      if ls /lib/ld-musl-* > /dev/null 2>&1 && ! ls /lib*/ld-linux* > /dev/null 2>&1; then file=$file-musl; fi ;;
    Darwin)
      # A terminal under Rosetta says x86_64 on a Mac with Apple silicon.
      if [ "$(sysctl -n hw.optional.arm64 2> /dev/null || true)" = 1 ]; then cpu=arm64; fi
      file=mihrab-darwin-$cpu ;;
    *) stop "this is for Linux and macOS. For Windows, see https://github.com/MihrabHQ/mihrab-cli/blob/main/docs/install.md#windows" ;;
  esac

  mkdir -p "$dir" 2> /dev/null || stop "$dir cannot be made. Run it as root, or name another folder with MIHRAB_DIR"
  [ -w "$dir" ] || stop "$dir cannot be written to. Run it as root, or name another folder with MIHRAB_DIR"
  tmp=$(mktemp -d "$dir/.mihrab-XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM

  echo "Downloading $file …"
  fetch "$releases/latest/download/SHA256SUMS.txt" "$tmp/sums"
  fetch "$releases/latest/download/$file" "$tmp/mihrab"
  sum=$(awk -v f="$file" '$2 == f || $2 == "*" f { print $1 }' "$tmp/sums")
  [ -n "$sum" ] || stop "the newest release has no $file"
  [ "$(sha256 "$tmp/mihrab")" = "$sum" ] || stop "the download is not whole: its checksum is not the one in the release"
  chmod 755 "$tmp/mihrab"
  version=$("$tmp/mihrab" --version) || stop "it does not run on this machine$(needs)"
  mv -f "$tmp/mihrab" "$dir/mihrab"
  echo "Installed mihrab $version in $dir"

  first=$(command -v mihrab || true)
  case :$PATH: in
    *":$dir:"*)
      if [ "$first" != "$dir/mihrab" ]; then echo "Another mihrab comes before it: $first"; fi ;;
    *)
      echo
      echo "Your terminal does not look in $dir yet. Add this line to $(profile), and open a new terminal:"
      echo "  export PATH=\"$dir:\$PATH\"" ;;
  esac
  echo
  echo "Set your city:  mihrab init"
  echo "Update it:      the same line as now, again"
}

stop() {
  echo "mihrab: $1" >&2
  exit 1
}

needs() {
  case $file in *-musl) echo ". On Alpine it needs libstdc++: apk add libstdc++" ;; esac
}

# To be read, and not opened.
# shellcheck disable=SC2088
profile() {
  case ${SHELL:-} in
    */zsh) echo "~/.zshrc" ;;
    */bash) echo "~/.bashrc" ;;
    *) echo "~/.profile" ;;
  esac
}

fetch() {
  if command -v curl > /dev/null; then
    curl -fsSL --retry 3 -o "$2" "$1"
  elif command -v wget > /dev/null; then
    wget -qO "$2" "$1"
  else
    stop "it needs curl or wget"
  fi || stop "$1 could not be downloaded"
}

sha256() {
  if command -v sha256sum > /dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

# Last, so that a script cut short in the download does nothing.
main "$@"
