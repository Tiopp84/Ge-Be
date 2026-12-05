#!/usr/bin/env bash
set -euo pipefail
sha=${GITHUB_SHA:-local-$(date +%s)}
[[ $sha =~ ^([a-f0-9]{40}|local-[0-9]+)$ ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/releases/$sha"
cp -R dist "$tmp/releases/$sha/"
cp package.json package-lock.json "$tmp/"
cat > "$tmp/ge-be.js" <<JS
process.env.GE_REVISION = '$sha';
process.env.PORT = process.env.SERVER_PORT || process.env.PORT || '27040';
require('./releases/$sha/dist/index.js');
JS
tar -czf ge-be.tar.gz -C "$tmp" package.json package-lock.json releases ge-be.js
