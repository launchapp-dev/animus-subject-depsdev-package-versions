# animus-subject-depsdev-package-versions

deps.dev package versions subject backend for Animus.

## Install

```bash
animus plugin install launchapp-dev/animus-subject-depsdev-package-versions --signature-policy strict
```

## Configuration

Required environment:

- `DEPSDEV_SYSTEM`
- `DEPSDEV_PACKAGE`

Optional environment:

- `DEPSDEV_API_URL` defaults to `https://api.deps.dev/v3`.
- `DEPSDEV_WEB_URL` defaults to `https://deps.dev`.
- `DEPSDEV_QUERY` applies a local text query to list calls.
- `DEPSDEV_LIMIT` caps list calls between 1 and 1500 package versions.

## Subject Kind

This plugin serves `depsdev.package.version` subjects. Subject ids are shaped as:

```text
depsdev.package.version:NPM:react:18.2.0
```

The plugin lists deps.dev package versions for a configured ecosystem and
package. Version key, publication timestamp, default/deprecated flags,
deprecation reason, licenses, advisories, links, API URL, web URL, and raw
version metadata are preserved in `custom`.
