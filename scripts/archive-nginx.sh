#!/bin/sh
# Use the edition baked into the web bundle. No request field selects a service or lane.
set -eu
case "$1" in
  pledge)  namespace=pledge-backend; lane=pledge-1 ;;
  phoenix) namespace=pledge-backend-phoenix; lane=phoenix-1 ;;
  *) echo "Unknown explorer edition" >&2; exit 1 ;;
esac
sed -e "s/ARCHIVE_NAMESPACE/$namespace/g" -e "s/ARCHIVE_LANE/$lane/g" nginx.conf
