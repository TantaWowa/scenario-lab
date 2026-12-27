# Releasing Scenario Lab

## Publish a new version

1. Start a pull request from current `main`. Bump the stable version with `npm version patch --no-git-tag-version` or choose the appropriate minor or major increment. Review `npm pack --dry-run` for private data, local settings and unexpected files. Run `npm test`.
2. Follow the repository’s review rules and wait for the pull request tests. Merge the version change into `main`. [Publish to npm](https://github.com/TantaWowa/scenario-lab/actions/workflows/publish.yml) runs automatically. A change to the publication workflow itself requires a manual dispatch.
3. Check the run log and the [public package](https://www.npmjs.com/package/@tantawowa/scenario-lab). Confirm the release version, integrity and provenance point to the expected commit.

The workflow finds the merged pull request and checks its test result. It packs the merged tree, runs the full suite and verifies that the consumer test installed a tarball with the same SHA-512 digest. Only the publisher can request an OIDC token. It downloads that archive, checks the digest and current `main` commit again, and publishes with provenance without checking out or running package code.

## Recover a release

For the first release or after a transient failure, check the current `package.json` on `main` and supply that exact version. For example, for version `0.2.1` run

```sh
gh workflow run publish.yml --ref main -f version=0.2.1
```

An identical published version is skipped. A different version in the manifest, changed bytes under the same version or an unverified registry response stops publication. If the package changed, submit a fresh version bump through review. If the registry accepted a release but a later check failed, inspect the published provenance and integrity before retrying. Never replace an existing release.

If authentication fails, verify the [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) allows direct publication from `TantaWowa/scenario-lab`, workflow `publish.yml`, environment `npm`. Keep this environment restricted to the `main` branch. Use a GitHub-hosted runner with Node 24 and npm 11.5.1 or later. No stored npm credential is needed.

## Upgrade an application

[Pin the exact release](integration.md#install-and-link) and commit both package files. In a clean consumer, run `npm ci`, `npm audit signatures` and `./node_modules/.bin/scenario-lab --project lantern --print`. Check that the package lock integrity matches the release log and run the application’s own scenarios. To roll back, restore the previous manifest and lockfile together and reinstall with `npm ci`.
