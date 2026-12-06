# Tasks

## 1. Bundle server runtime migrations

- [x] 1.1 Build the server image from a repository-root context, add a root `.dockerignore` that excludes credentials and unrelated files, and copy `db/migrations` into `/app/migrations`; verify a `linux/amd64` image contains readable migrations and the existing non-root runtime can start and apply them.

## 2. Publish versioned GHCR images

- [x] 2.1 Add a GitHub Actions workflow triggered only by `v*` tags that builds and publishes the server and web images to their private GHCR packages for `linux/amd64`, granting only `contents: read` and `packages: write`; verify workflow syntax and confirm a test release tag publishes both images with the requested platform and version tag.
- [x] 2.2 Add `scripts/build-amd64.sh` to validate a semantic version and build both local images for `linux/amd64`; verify shell syntax, usage/error cases, and resulting image architecture and tags.
- [x] 2.3 Add `scripts/publish-ghcr.sh` to push the selected built image tags using an interactively read GHCR credential that is never placed in arguments or persisted after use; verify shell syntax, architecture/missing-image handling, and safe credential prompting with a temporary Docker config.
- [x] 2.4 With operator authorization, smoke-publish a designated test version to both private GHCR packages and confirm both pushes succeed.

## 3. Deploy from images with Compose

- [x] 3.1 Change the root Compose configuration to pull the server and web images using a required `IMAGE_TAG`, bind HTTP ports to loopback, remove source-dependent migration mounts, and add a local build overlay while updating local startup commands; verify both the VPS and local-build Compose configurations resolve without unintended bind mounts or privilege changes.
- [x] 3.2 Update `.env.example` and README deployment instructions for a supported Hostinger Ubuntu LTS x86_64 image, Docker Engine and Compose prerequisites, private GHCR read-only login, version selection, HTTPS reverse-proxy and firewall requirements, production environment values, upgrade and rollback; verify the documented commands match the Compose configuration and secrets remain external.
- [x] 3.3 Parameterize loopback web/API and ICE host ports in Compose, retaining current production defaults; verify production and canary Compose projects resolve to distinct ports and named volumes without changing existing defaults.
- [x] 3.4 Add `scripts/upgrade.sh` with local SSH orchestration and remote canary mode that requires backup confirmation, creates and retains a protected database dump, restores an isolated canary database, and starts the selected images on alternate ports with optional subdomain guidance; verify declined-backup and backup-failure paths leave production unchanged, mock successful orchestration, and verify Compose health checks are awaited.
- [x] 3.5 Update the Hostinger README with the three script commands, backup and canary prompts, alternate-port/subdomain test procedure, manual proxy switch guidance, and explicit canary cleanup; verify documented commands and default ports against the scripts and Compose configuration.
- [x] 3.6 Deploy the canary on a supported Hostinger Ubuntu LTS x86_64 VPS using private GHCR read-only access; verify server/web health, migration application, restored test data, non-root runtime, and production isolation before marking VPS validation complete.
