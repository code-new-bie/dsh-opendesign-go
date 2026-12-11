#!/usr/bin/env bash
# Publish a verified archive with OIDC; distinguish an absent version from registry failure.
set -euo pipefail
version="${1:?version required}"
archive="${2:?archive required}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
name='@code-new-bie/dsh-opendesign-go'
url="https://registry.npmjs.org/@code-new-bie%2Fdsh-opendesign-go/$version"
metadata="$(mktemp)"
trap 'rm -f "$metadata"' EXIT

lookup() {
  local status
  status="$(curl --silent --show-error --connect-timeout 10 --max-time 25 --header 'Cache-Control: no-cache' --output "$metadata" --write-out '%{http_code}' "$url")" || return 2
  case "$status" in
    200) node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(p.name!==process.argv[2]||p.version!==process.argv[3]||!p.dist?.integrity)process.exit(1)' "$metadata" "$name" "$version" || return 2 ;;
    404) return 1 ;;
    *) echo "Registry HTTP $status" >&2; return 2 ;;
  esac
}

if lookup; then
  echo "$name@$version is already published; no overwrite."
  exit 0
else
  status=$?
  [[ "$status" == 1 ]] || { echo "Cannot confirm version absence; no publish." >&2; exit 1; }
fi

# OIDC authenticates npm publish itself; no NODE_AUTH_TOKEN secret or npm whoami.
npm publish "$archive" --access public --ignore-scripts --registry=https://registry.npmjs.org/
integrity="sha512-$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)"
for attempt in {1..12}; do
  if lookup; then
    node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));if(p.dist.integrity!==process.argv[2])process.exit(1)' "$metadata" "$integrity"
    echo "Verified $name@$version and archive integrity."
    exit 0
  fi
  sleep 10
done
echo "npm publish succeeded, but public registry verification has not completed. Check the version before retrying." >&2
exit 1
