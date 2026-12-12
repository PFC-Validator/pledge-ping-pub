#!/bin/sh
# Exercise both production templates against a local echo fixture.
set -eu
image=nginxinc/nginx-unprivileged:1.27-alpine
tmp=$(mktemp -d)
network="ping-archive-$$"
cleanup() {
  docker rm -f "$network-pledge" "$network-phoenix" "$network-api" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -f "$tmp/echo.conf" "$tmp/pledge.template" "$tmp/phoenix.template"
  rmdir "$tmp"
}
trap cleanup EXIT
docker network create "$network" >/dev/null
cat > "$tmp/echo.conf" <<'EOF'
server {
  listen 8080;
  location / {
    default_type text/plain;
    return 200 "$host$request_uri|$http_cookie|$http_authorization";
  }
}
EOF
pledge=pledge-archive-api.pledge-backend.svc.cluster.local
phoenix=pledge-archive-api.pledge-backend-phoenix.svc.cluster.local
docker run --rm -d --name "$network-api" --network "$network" --network-alias "$pledge" --network-alias "$phoenix" \
  -v "$tmp/echo.conf:/etc/nginx/conf.d/default.conf:ro" "$image" >/dev/null
for edition in pledge phoenix; do
  sh scripts/archive-nginx.sh "$edition" > "$tmp/$edition.template"
  docker run -d --name "$network-$edition" --network "$network" -p 127.0.0.1::8080 \
    -e NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 -e 'NGINX_ENVSUBST_FILTER=^NGINX_LOCAL_RESOLVERS$' \
    -v "$tmp/$edition.template:/etc/nginx/templates/default.conf.template:ro" "$image" >/dev/null
  port=""
  for i in 1 2 3 4 5; do
    port=$(docker port "$network-$edition" 8080/tcp 2>/dev/null) && [ -n "$port" ] && break
    sleep 1
  done
  test -n "$port" || { docker logs "$network-$edition"; exit 1; }
  root=http://$port
  # Docker can accept TCP before the Nginx entrypoint finishes rendering its template.
  ready=false
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if curl --max-time 2 -fs "$root/healthz" >/dev/null; then
      ready=true
      break
    fi
    sleep 1
  done
  if [ "$ready" != true ]; then
    docker logs "$network-$edition"
    exit 1
  fi
  if [ "$edition" = phoenix ]; then target=$phoenix/v1/phoenix-1/1; else target=$pledge/v1/pledge-1/1; fi
  address=terra1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq
  flow="address=$address&direction=out&max_height=321"
  month='from=2025-12-01T00%3A00%3A00Z&until=2026-01-01T00%3A00%3A00Z&denom=factory%2Fterra%2Funit'
  for path in "transfer-totals?$flow&group_by=month&limit=25" \
    "transfer-totals?$flow&$month&group_by=counterparty&limit=25&after=YWJj" \
    "transfers?$flow&$month&counterparty=$address&limit=25&before=321%3A2%3A0" \
    "transactions?proposal_id=42&status=success&expand=messages&limit=25&address=$address&before=321%3A2" \
    "transactions?address=$address&role=sender&contract=$address&status=success&expand=messages&limit=25&before=321%3A0" \
    "contract-cohorts?contract=$address" coverage blocks/123 "transactions/$(printf '%064d' 1)" \
    'transactions?address=terra1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq&limit=10' 'transactions?address=terra1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq&limit=10&before=100%3A0'; do
    result=$(curl -fsS -H 'Cookie: fixture=true' -H 'Authorization: fixture' "$root/archive/$path")
    test "$result" = "$target/$path||" || { echo "Unexpected route $result"; exit 1; }
  done
  for path in "contract-cohorts?contract=$address&extra=1" "transfer-totals?$flow&group_by=month&limit=200" lanes readyz transactions 'coverage?limit=1' 'transactions?address=terra1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq&limit=200'; do
    test "$(curl -s -o /dev/null -w '%{http_code}' "$root/archive/$path")" = 404
  done
  test "$(curl -s -X POST -o /dev/null -w '%{http_code}' "$root/archive/coverage")" = 405
  docker stop "$network-$edition" >/dev/null
  echo "$edition archive proxy OK"
done
