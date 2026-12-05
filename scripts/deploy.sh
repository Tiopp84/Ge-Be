#!/usr/bin/env bash
set -euo pipefail
: "${PANEL_KEY:?Missing PANEL_KEY}" "${SERVER_ID:?Missing SERVER_ID}" "${HEALTH_URL:?Missing HEALTH_URL}" "${GITHUB_SHA:?}"
[[ $SERVER_ID =~ ^[a-f0-9]{8}$ ]]
base="https://panel.nodaroo.com/api/client/servers/$SERVER_ID"
api() {
  curl -fsS --max-time 90 -H "Authorization: Bearer $PANEL_KEY" -H 'Accept: application/json' "$base/$1" "${@:2}"
}
# Nodaroo expands *.js before evaluating its startup command. Fail before
# changing the running release if a legacy file or directory would match.
entries=$(api 'files/list?directory=%2F' | jq -er '
  .data | map(.attributes.name | select(endswith(".js") and . != "tunnel.js" and (startswith(".") | not))) | length')
if [[ "$entries" != 0 ]]; then
  echo 'Move extra root *.js entries out of /home/container. Keep only tunnel.js. Server was not restarted.' >&2
  exit 1
fi
# Only send the panel token to the panel. Wings receives a temporary signed URL.
url=$(api files/upload | jq -er '.attributes.url | select(startswith("https://"))')
echo "::add-mask::$url"
name="ge-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}.tar.gz"
curl -fsS --max-time 120 -F "files=@ge-be.tar.gz;filename=$name" "$url" >/dev/null
api files/decompress -H 'Content-Type: application/json' -d "{\"root\":\"/\",\"file\":\"$name\"}"
api power -H 'Content-Type: application/json' -d '{"signal":"restart"}'
for i in {1..30}; do
  if curl -fsS --max-time 5 "$HEALTH_URL" | jq -e --arg sha "$GITHUB_SHA" '.ok == true and .service == "language-be" and .revision == $sha' >/dev/null; then
    echo "Verified $GITHUB_SHA"
    exit 0
  fi
  sleep 4
done
echo 'Health check failed. Check Startup, Console and the public URL.' >&2
exit 1
