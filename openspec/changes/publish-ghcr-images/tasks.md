# Tasks

## 1. Bundle server runtime migrations

- [x] 1.1 Build the server image from a repository-root context, add a root `.dockerignore` that excludes credentials and unrelated files, and copy `db/migrations` into `/app/migrations`; verify a `linux/amd64` image contains readable migrations and the existing non-root runtime can start and apply them.

## 2. Publish versioned GHCR images

- [ ] 2.1 Add a GitHub Actions workflow triggered only by `v*` tags that builds and publishes the server and web images to their private GHCR packages for `linux/amd64`, granting only `contents: read` and `packages: write`; verify workflow syntax and confirm a test release tag publishes both images with the requested platform and version tag.

## 3. Deploy from images with Compose

- [x] 3.1 Change the root Compose configuration to pull the server and web images using a required `IMAGE_TAG`, bind HTTP ports to loopback, remove source-dependent migration mounts, and add a local build overlay while updating local startup commands; verify both the VPS and local-build Compose configurations resolve without unintended bind mounts or privilege changes.
- [x] 3.2 Update `.env.example` and README deployment instructions for a supported Hostinger Ubuntu LTS x86_64 image, Docker Engine and Compose prerequisites, private GHCR read-only login, version selection, HTTPS reverse-proxy and firewall requirements, production environment values, upgrade and rollback; verify the documented commands match the Compose configuration and secrets remain external.
- [ ] 3.3 Deploy a published version on a supported Hostinger Ubuntu LTS x86_64 VPS using only the Compose file and environment file; verify private image pulls succeed with read-only package access, web/server health checks pass, migrations apply, PostgreSQL data survives an application image upgrade, and application containers run as non-root.
