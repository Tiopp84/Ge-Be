#!/usr/bin/env bash
set -euo pipefail
: "${PANEL_KEY:?}" "${SERVER_ID:?}" "${HEALTH_URL:?}" "${GITHUB_SHA:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}"
[[ $SERVER_ID =~ ^[a-f0-9]{8}$ && $GITHUB_SHA =~ ^[a-f0-9]{40}$ && $HEALTH_URL == https://* ]]
base="https://panel.nodaroo.com/api/client/servers/$SERVER_ID"
run="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
name="ge-$run.tar.gz"
summary() {
  echo "$1"
  if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
    printf '%s\n\n' "$1" >> "$GITHUB_STEP_SUMMARY" || true
  fi
}
api() {
  curl -fsS --max-time 90 -H "Authorization: Bearer $PANEL_KEY" -H 'Accept: application/json' "$base/$1" "${@:2}"
}
post() { api "$1" -H 'Content-Type: application/json' -d "$2"; }
unpack() { post files/decompress "$(jq -cn --arg file "$1" '{root:"/",file:$file}')"; }
state() { api resources --max-time 5 | jq -er '.attributes.current_state'; }
revision() {
  curl -fsS --max-time 5 -H 'Cache-Control: no-cache' "$HEALTH_URL?probe=$run-$RANDOM" |
    jq -er 'select(.ok == true and .service == "language-be") | .revision | select(test("^[0-9a-f]{40}$"))'
}
wait_for() {
  local expected=$1 i current consecutive=0
  for i in {1..30}; do
    if current=$(revision 2>/dev/null) && [[ $current == "$expected" ]] && [[ $(state) == running ]]; then
      consecutive=$((consecutive+1))
      if (( consecutive >= 2 )); then
        echo "Verified $expected"
        return 0
      fi
    else
      consecutive=0
    fi
    echo "Waiting for $expected ($i/30)"
    sleep 4
  done
  return 1
}
# Do not change production until both the running version and its files are known.
entries=$(api 'files/list?directory=%2F' | jq -er '
  .data | map(.attributes.name | select(endswith(".js") and . != "tunnel.js" and (startswith(".") | not))) | length')
[[ $entries == 0 ]] || { echo '::error::Move extra root *.js files before deploying.'; exit 1; }
old=$(revision) || { echo '::error::Cannot identify a healthy current release. Production unchanged.'; exit 1; }
launcher=$(api 'files/contents?file=%2Fge-be.cjs')
[[ $launcher == *"GE_REVISION = '$old'"* && $launcher == *"releases/$old/dist/index.js"* ]] ||
  { echo '::error::Launcher and live revision disagree. Inspect the server first.'; exit 1; }
api "files/list?directory=%2Freleases%2F$old%2Fdist" |
  jq -e 'any(.data[]; .attributes.name == "index.js")' >/dev/null
if [[ $old == "$GITHUB_SHA" ]]; then
  summary "Already serving $old. No restart needed."
  exit 0
fi

# releases/<old> stays in place. Only snapshot the four shared runtime files.
# Never archive the entire root: it contains credentials.
backup=$(post files/compress '{"root":"/","files":["tunnel.js","ge-be.cjs","package.json","package-lock.json"]}' |
  jq -er '.attributes.name | select(test("^[A-Za-z0-9_.-]+[.]tar[.]gz$"))')
download=$(api "files/download?file=%2F$backup" | jq -er '.attributes.url | select(startswith("https://"))')
echo "::add-mask::$download"
members=$(curl -fsS --max-time 60 "$download" | tar tzf - | LC_ALL=C sort)
[[ $members == $'ge-be.cjs\npackage-lock.json\npackage.json\ntunnel.js' ]] ||
  { echo '::error::Incomplete recovery archive. Production unchanged.'; exit 1; }
summary "Previous healthy revision: $old. Keep releases/$old and the Nodaroo archive $backup together."
summary "Requested revision: $GITHUB_SHA."
url=$(api files/upload | jq -er '.attributes.url | select(startswith("https://"))')
echo "::add-mask::$url"
curl -fsS --max-time 120 -F "files=@ge-be.tar.gz;filename=$name" "$url" >/dev/null ||
  { echo '::error::Upload failed. Production unchanged.'; exit 1; }
[[ $(revision) == "$old" ]] || { echo '::error::Live release changed before extraction. Stopping.'; exit 1; }

# Extraction can partially overwrite the root, so even its failure needs recovery.
if unpack "$name" && post power '{"signal":"restart"}' && wait_for "$GITHUB_SHA"; then
  summary "Deployment verified: $GITHUB_SHA."
  exit 0
fi

echo "::warning::Deployment failed. Restoring $old from $backup."
restore() {
  local status signal=restart i
  unpack "$backup" || return 1
  for i in {1..12}; do
    status=$(state) || return 1
    case "$status" in
      offline) signal=start; break ;;
      running) break ;;
      *) sleep 5 ;;
    esac
  done
  post power "{\"signal\":\"$signal\"}" || return 1
  wait_for "$old"
}
if restore; then
  summary "Deployment failed. Automatic rollback verified: $old is serving again."
  echo "::error::New release failed. Previous release restored."
else
  summary "URGENT: rollback could not be verified. Inspect Nodaroo Console, Tunnel and /health. Recovery archive: $backup. Expected: $old."
  echo "::error::Rollback unverified. Manual intervention required."
fi
exit 1
