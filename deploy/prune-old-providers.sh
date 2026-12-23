#!/bin/sh
# Remove the provider versions a version bump left behind.
#
# bun never deletes a replaced version from node_modules/.bun, so every bump of
# Claude Code or Codex leaves about 0.7 GB there. Those files are usually hard
# links into bun's install cache, so the space comes back only when the cache
# copy goes too: each old version found in this clone is removed from both.
#
# It touches only @openai/codex* and @anthropic-ai/claude-agent-sdk*, and only
# versions this clone holds and bun.lock no longer names. Other projects keep
# working, since their node_modules hold links of their own.
#
# The unit runs it after `bun install`. By hand, stop the bot first: a running
# bot may still start the old binaries.
#
# Usage: deploy/prune-old-providers.sh [clone-dir]

set -eu

ROOT="${1:-$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)}"
LOCK="$ROOT/bun.lock"
STORE="$ROOT/node_modules/.bun"
# Where bun itself looks, in its order.
CACHE="${BUN_INSTALL_CACHE_DIR:-${BUN_INSTALL:-$HOME/.bun}/install/cache}"
NAMES='@openai/codex[a-z0-9-]*|@anthropic-ai/claude-agent-sdk[a-z0-9-]*'

refuse() { echo "prune-old-providers: $*, nothing removed" >&2; exit 1; }

[ -r "$LOCK" ] || refuse "cannot read $LOCK"
# The closing brace tells a whole lockfile from one cut short.
grep -q '"packages": {' "$LOCK" && [ "$(tail -n 1 "$LOCK")" = "}" ] ||
  refuse "$LOCK is not a complete bun lockfile"

# One "@scope/name@version" per line.
KEEP="$(grep -oE "\"($NAMES)@[^\"@ ]+\"" "$LOCK" | tr -d '"' | sort -u)"
[ -n "$KEEP" ] || refuse "$LOCK names no provider package"

removed=0
for dir in "$STORE"/@openai+codex* "$STORE"/@anthropic-ai+claude-agent-sdk*; do
  [ -d "$dir" ] || continue
  # "@scope+name@version", then "+hash" when the package has peers.
  entry="${dir##*/}"
  scope="${entry%%+*}"
  rest="${entry#*+}"
  name="${rest%%@*}"
  version="${rest#*@}"
  version="${version%%+*}"
  if printf '%s\n' "$KEEP" | grep -qxF -- "$scope/$name@$version"; then
    continue
  fi
  # The cache names a platform build "0.1.0-<hash>", not "0.1.0-linux-x64", so
  # there the base version decides. It goes first: a run cut short in between
  # still finds the version in the clone next time.
  base="${version%%-*}"
  if ! printf '%s\n' "$KEEP" | sed 's/-[^@]*$//' | grep -qxF -- "$scope/$name@$base"; then
    rm -rf -- "$CACHE/$scope/$name@$base@@@"* "$CACHE/$scope/$name@$base-"*@@@* \
      "$CACHE/$scope/$name/$base@@@"* "$CACHE/$scope/$name/$base-"*@@@*
  fi
  rm -rf -- "$dir"
  echo "removed $entry"
  removed=$((removed + 1))
done

echo "prune-old-providers: removed $removed old provider versions"
