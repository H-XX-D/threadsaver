#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${THREADSAVER_REPO:-https://github.com/H-XX-D/threadsaver.git}"
REF="${THREADSAVER_REF:-main}"
INSTALL_DIR="${THREADSAVER_HOME:-$HOME/.local/share/threadsaver}"
BIN_DIR="${THREADSAVER_BIN_DIR:-$HOME/.local/bin}"
SKIP_CHROME="${THREADSAVER_SKIP_CHROME:-0}"
SKIP_SAFARI="${THREADSAVER_SKIP_SAFARI:-0}"
RUN_TESTS="${THREADSAVER_RUN_TESTS:-0}"

log() {
  printf '%s\n' "$*"
}

warn() {
  printf 'warning: %s\n' "$*" >&2
}

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf 'error: missing required command: %s\n' "$1" >&2
    exit 1
  fi
}

copy_local_source() {
  local source_dir="$1"
  mkdir -p "$INSTALL_DIR"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete \
      --exclude '.git' \
      --exclude '.DS_Store' \
      --exclude 'build' \
      --exclude 'dist' \
      --exclude 'thread-exports' \
      "$source_dir"/ "$INSTALL_DIR"/
  else
    rm -rf "$INSTALL_DIR"
    mkdir -p "$INSTALL_DIR"
    cp -R "$source_dir"/. "$INSTALL_DIR"/
    rm -rf "$INSTALL_DIR/.git" "$INSTALL_DIR/build" "$INSTALL_DIR/dist" "$INSTALL_DIR/thread-exports"
    find "$INSTALL_DIR" -name .DS_Store -delete
  fi
}

checkout_repo() {
  if [ -d "$REPO_URL" ]; then
    log "Installing from local source: $REPO_URL"
    copy_local_source "$REPO_URL"
    return
  fi

  need git

  if [ -d "$INSTALL_DIR/.git" ]; then
    log "Updating $INSTALL_DIR"
    git -C "$INSTALL_DIR" fetch --tags origin
    if git -C "$INSTALL_DIR" rev-parse --verify "origin/$REF" >/dev/null 2>&1; then
      git -C "$INSTALL_DIR" checkout "$REF" >/dev/null 2>&1 || git -C "$INSTALL_DIR" checkout -B "$REF" "origin/$REF"
      git -C "$INSTALL_DIR" reset --hard "origin/$REF"
    else
      git -C "$INSTALL_DIR" checkout "$REF"
      git -C "$INSTALL_DIR" pull --ff-only origin "$REF"
    fi
  else
    rm -rf "$INSTALL_DIR"
    mkdir -p "$(dirname "$INSTALL_DIR")"
    log "Cloning $REPO_URL -> $INSTALL_DIR"
    if ! git clone --depth 1 --branch "$REF" "$REPO_URL" "$INSTALL_DIR"; then
      if [ "$REF" = "main" ]; then
        warn "main branch clone failed; retrying master"
        git clone --depth 1 --branch master "$REPO_URL" "$INSTALL_DIR"
      else
        exit 1
      fi
    fi
  fi
}

install_cli() {
  mkdir -p "$BIN_DIR"
  chmod +x "$INSTALL_DIR/cli/threadsaver.js"
  ln -sfn "$INSTALL_DIR/cli/threadsaver.js" "$BIN_DIR/threadsaver"
  log "CLI installed: $BIN_DIR/threadsaver"
}

build_packages() {
  need node
  need npm

  if [ "$RUN_TESTS" = "1" ]; then
    log "Running tests"
    npm --prefix "$INSTALL_DIR" test
  fi

  if [ "$SKIP_CHROME" != "1" ]; then
    log "Building Chrome extension"
    npm --prefix "$INSTALL_DIR" run make:chrome
  fi

  if [ "$SKIP_SAFARI" != "1" ] && [ "$(uname -s)" = "Darwin" ] && command -v xcrun >/dev/null 2>&1; then
    if xcrun safari-web-extension-converter --help >/dev/null 2>&1; then
      log "Generating Safari Xcode wrapper"
      if ! npm --prefix "$INSTALL_DIR" run make:safari; then
        warn "Safari wrapper generation failed; Chrome extension and CLI are still installed"
      fi
    else
      warn "Safari converter is unavailable; install full Xcode to generate the Safari wrapper"
    fi
  fi
}

print_done() {
  log ""
  log "ThreadSaver installed."
  log "Install dir: $INSTALL_DIR"
  log "CLI: $BIN_DIR/threadsaver"
  log "Chrome unpacked extension: $INSTALL_DIR/dist/chrome-extension"
  log "Chrome ZIP: $INSTALL_DIR/dist/threadsaver-chrome.zip"
  if [ -d "$INSTALL_DIR/build/ThreadSaver" ]; then
    log "Safari Xcode project: $INSTALL_DIR/build/ThreadSaver"
  fi
  case ":$PATH:" in
    *":$BIN_DIR:"*) ;;
    *) warn "$BIN_DIR is not in PATH. Add this to your shell profile: export PATH=\"$BIN_DIR:\$PATH\"" ;;
  esac
}

checkout_repo
install_cli
build_packages
print_done
