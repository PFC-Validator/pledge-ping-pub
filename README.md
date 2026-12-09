# Pledgeway Explorer

Read-only block explorer for the three Pledgeway network lanes. The application
is deployed at `https://ping.pledge.pfc.zone` and reads public LCD and RPC
endpoints directly; it does not cache chain state.

The signing UI is deliberately removed. Pledge-1, Pledge-2 and Pledge-3 are
independent forks that share an account prefix and chain identifier, so a wallet
cannot reliably communicate which fork will receive a transaction.

## Local verification

```sh
docker build -t pledge-ping-pub:local .
docker run --rm -p 8080:8080 pledge-ping-pub:local
```

The health endpoint is `/healthz`.

## Network configuration

Network definitions live in `chains/mainnet/pledge-{1,2,3}.json`. Pledge-3 is
listed as staged until its public LCD and RPC services are live.

## Upstream

This project is a Pledgeway-focused fork of
[ping-pub/explorer](https://github.com/ping-pub/explorer). The upstream license
and contributor history are retained.
