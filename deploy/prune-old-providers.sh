#!/bin/sh
# Remove old provider versions that `bun install` leaves behind.
#
# bun never deletes the versions a bump replaced, so node_modules/.bun gains
# about 0.7 GB (the Claude Code and Codex binaries) on every provider bump.
# Those files are usually hard links into bun's install cache, so deleting the
# copy in node_modules frees nothing until the cache copy goes too: this
# removes both.
#
# It touches only these packages, and only versions bun.lock does not name:
#   @openai/codex, @openai/codex-sdk, @anthropic-ai/claude-agent-sdk, and the
#   platform packages that start with @anthropic-ai/claude-agent-sdk-
# It does nothing when bun.lock cannot be read or does not look like a lockfile.
# Other projects keep working: their node_modules hold their own links.
#
# Usage: deploy/prune-old-providers.sh [clone-dir]
#   clone-dir defaults to the clone this script is in. The cache is
#   BUN_INSTALL_CACHE_DIR, else $BUN_INSTALL/install/cache, else
#   ~/.bun/install/cache, as bun picks it.
# The unit runs it after `bun install`, with a "-" so a failure never blocks
# the start.

set -eu

ROOT="${1:-$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)}"
LOCK="$ROOT/bun.lock"
STORE="$ROOT/node_modules/.bun"
CACHE="${BUN_INSTALL_CACHE_DIR:-${BUN_INSTALL:-$HOME/.bun}/install/cache}"

NAMES='@openai/codex(-sdk)?|@anthropic-ai/claude-agent-sdk(-[a-z0-9-]+)?'

refuse() { echo "prune-old-providers: $*, nothing removed" >&2; exit 1; }

[ -r "$LOCK" ] || refuse "cannot read $LOCK"
grep -q '"lockfileVersion"' "$LOCK" && grep -q '"packages"' "$LOCK" || refuse "$LOCK does not look like a bun lockfile"

# One "name@version" per line, as the lockfile writes them as values.
KEEP="$(grep -oE "\"($NAMES)@[^\"@ ]+\"" "$LOCK" | tr -d '"' | sort -u)" || true
[ -n "$KEEP" ] || refuse "$LOCK names no provider package"

# Lockfile "@scope/name@ver" -> store directory "@scope+name@ver".
KEEP_DIRS="$(printf '%s\n' "$KEEP" | sed 's|/|+|')"

removed=0

# node_modules/.bun/<@scope+name@ver[+peer-hash]>
if [ -d "$STORE" ]; then
  for dir in "$STORE"/@openai+codex* "$STORE"/@anthropic-ai+claude-agent-sdk*; do
    [ -d "$dir" ] || continue
    entry="$(basename "$dir")"
    id="$(printf '%s' "$entry" | sed 's/\(@[^@+]*\)+[^@]*$/\1/')"
    if ! printf '%s\n' "$KEEP_DIRS" | grep -qxF -- "$id"; then
      rm -rf -- "$dir"
      echo "removed $dir"
      removed=$((removed + 1))
    fi
  done
fi

# <cache>/<scope>/<name>@<version>@@@1 (a platform build keeps its base
# version before a "-hash", so compare base versions: anything still named in
# the lockfile stays).
KEEP_BASES="$(printf '%s\n' "$KEEP" | sed -E 's/^(@[^@]+)@([^-]+).*$/\1@\2/' | sort -u)"
for scope in @openai @anthropic-ai; do
  [ -d "$CACHE/$scope" ] || continue
  for dir in "$CACHE/$scope"/*@*@@@1; do
    [ -d "$dir" ] || continue
    entry="$(basename "$dir")"
    name="${entry%%@*}"
    printf '%s\n' "$scope/$name" | grep -qE "^($NAMES)\$" || continue
    printf '%s\n' "$KEEP" | grep -q "^$scope/$name@" || continue
    version="${entry#*@}"
    version="${version%%@@@*}"
    base="${version%%-*}"
    if ! printf '%s\n' "$KEEP_BASES" | grep -qxF -- "$scope/$name@$base"; then
      rm -rf -- "$dir"
      echo "removed $dir"
      removed=$((removed + 1))
    fi
  done
done

echo "prune-old-providers: removed $removed old provider directories"
