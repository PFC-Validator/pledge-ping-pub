#!/bin/sh
set -eu

destination=${1:?Expected the testnet web root}
test -d "$destination"
test -f ./dist/index.html
if [ -e ./dist/test.html ] || [ -L ./dist/test.html ]; then
  echo 'Unexpected test page in the production build' >&2
  exit 1
fi

# Copy deployments leave files from earlier releases in place.
rm -f -- "$destination/test.html"
cp -rf ./dist/* "$destination/"
