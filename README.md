# Pledgeway Explorer

Block explorer for the three Pledgeway network lanes. The application
is deployed at `https://ping.pledge.pfc.zone` and reads public LCD and RPC
endpoints directly; it does not cache chain state.

The one transaction it signs is a vote, and Keplr signs it: the explorer sends it
to the lane being viewed and to nothing else. Pledge-1, Pledge-2 and Pledge-3 are
independent forks that share an account prefix and chain identifier, so a
signature for one lane is a valid vote on any of them. The review of a vote says
so, and asks for it to be acknowledged before Keplr is asked to sign.

## Local verification

```sh
docker build -t pledge-ping-pub:local .
docker run --rm -p 8080:8080 pledge-ping-pub:local
```

The health endpoint is `/healthz`.

## Editions

One codebase builds two explorers. The build picks one by `VITE_EDITION`, and
each has its own chains, wordmark and vocabulary:

| Edition | `VITE_EDITION` | Site | Chains | Image tags |
| --- | --- | --- | --- | --- |
| Pledge (the default) | `pledge` | `ping.pledge.pfc.zone` | `chains/pledge/` | `sha-<sha>`, `latest`, `vX.Y.Z` |
| Terra, Phoenix-1 | `phoenix` | `ping.pfc.zone` | `chains/phoenix/` | `sha-<sha>-phoenix`, `phoenix`, `vX.Y.Z-phoenix` |

The image is `ghcr.io/pfc-validator/pledge-ping-pub`; the workflow builds and
pushes one for each edition. The footer shows the Git version used to build it.
The title, brandmark and links in the top bar are set in `editions/<edition>.json`.

```sh
VITE_EDITION=phoenix yarn build
docker build --build-arg VITE_EDITION=phoenix \
  --build-arg VITE_BUILD_VERSION="$(git describe --tags --match 'v[0-9]*' --always HEAD)" \
  -t phoenix-ping-pub:local .
```

## Network configuration

Network definitions live in `chains/<edition>/`, one file to a chain:
`chains/pledge/pledge-{1,2,3}.json` and `chains/phoenix/terra.json`. Pledge-3
is listed as staged until its public LCD and RPC services are live.

## Token icons

Run `node scripts/terra-logos.mjs` to refresh `src/data/terra-logos.json` from the
[Terra asset list](https://github.com/cosmos/chain-registry/blob/master/terra2/assetlist.json).
The explorer matches icons by full IBC denomination, factory denomination or
CW20 contract address. The index also includes the Axelar USDC and Stride STRD
routes on Phoenix. The browser loads only the images it displays.

## Upstream

This project is a Pledgeway-focused fork of
[ping-pub/explorer](https://github.com/ping-pub/explorer). The upstream license
and contributor history are retained.
