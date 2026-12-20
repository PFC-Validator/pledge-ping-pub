#!/bin/sh
# Only the edition baked into the bundle determines which archives can be reached.
# Match the same raw URI as $archive_read. Only fixed targets enter proxy_pass.
set -eu
case "$1" in
  pledge)
    prefix='(?:pledge-[23]/)?'
    cat <<'MAP'
map $request_uri $archive_target {
  ~^/archive/pledge-2/ pledge-2-archive-api.phoenix-reader.svc.cluster.local:8080/v1/pledge-2/1;
  ~^/archive/pledge-3/ pledge-3-archive-api.phoenix-reader.svc.cluster.local:8080/v1/pledge-3/1;
  default pledge-1-archive-api.phoenix-reader.svc.cluster.local:8080/v1/pledge-1/1;
}
MAP
    ;;
  phoenix)
    prefix='(?:legacy/)?'
    cat <<'MAP'
map $request_uri $archive_target {
  ~^/archive/legacy/ pledge-archive-api.pledge-backend-phoenix.svc.cluster.local:8080/v1/phoenix-1/1;
  default phoenix-archive-api.phoenix-reader.svc.cluster.local:8080/v1/phoenix-1/1;
}
MAP
    sed -e "s|ARCHIVE_PREFIX|$prefix|g" -e '/# EDITION_SERVICES/r scripts/relay-stats.conf' nginx.conf
    exit 0
    ;;
  verona)
    # Verona has a GraphQL reader, no Terra REST archive.
    sed -e 's/server_name _;/server_name verona.pfc.zone;/' -e '/^map .*[$]archive_read {/,/^}/d' \
        -e '/^  location \^~ \/archive\//,/^  }/c\
  location ^~ /archive/ { return 404; }
' -e '/# EDITION_SERVICES/r scripts/verona-services.conf' -e '/# EDITION_SERVICES/r scripts/relay-stats.conf' nginx.conf
    exit 0
    ;;
  *) echo "Unknown explorer edition" >&2; exit 1 ;;
esac
sed "s|ARCHIVE_PREFIX|$prefix|g" nginx.conf
