# Agent instructions for this repository

## GitHub CLI authentication

For every authenticated GitHub CLI operation in this repository, explicitly set
`GH_TOKEN` for that command using command substitution, then invoke `gh`. Do not
rely on the active CLI account or assume that a token must already be exported in
the session. `XXXX` stands for the account this repository is authorized for. It
is deliberately not named here:

```sh
GH_TOKEN="$(gh auth token --hostname github.com --user XXXX)" gh <command>
```

To identify that account, `gh auth status --hostname github.com` lists the
accounts that hold a token, and the authorized one answers `true` to
`gh api repos/<owner>/<repository> --jq '.permissions.push // false'` when run
with its token. An explicitly configured token retrieval command may be used
instead. Retrieve the token directly into the command's environment, never into
a file or transcript. Never use `gh auth switch`. Never print tokens or enable
shell tracing around credential retrieval. If retrieval fails or returns no
token, stop before the GitHub operation and report the failure. Do not
substitute a browser account or GitHub MCP identity for this required
authentication method.

## Commit and pull request authorship

Use the configured human Git identity. Omit AI co-author and contributor trailers from commits and AI attribution footers from pull request titles and descriptions.
