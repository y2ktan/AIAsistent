# Design

## Context

See `proposal.md` for motivation and `specs/container-image-publishing/spec.md` for the release and deployment contract. The root Compose file currently builds both application services locally and bind-mounts `db/migrations`; the Go server reads that directory at startup. Both application Dockerfiles already run their final containers as non-root users.

## Goals / Non-Goals

**Goals:**
- Keep the default Compose deployment independent of the source tree and use an explicit published version.
- Preserve the current local-build and local-AI development workflows.
- Limit publishing credentials to GitHub Actions and VPS credentials to package read access.
- Provide repeatable operator scripts for local AMD64 image creation, GHCR publication, and remote canary staging.

**Non-Goals:**
- Publish ARM images, public packages, or mutable `latest` tags.
- Automatically SSH into or restart the VPS when a version is published.
- Automatically change DNS or reverse-proxy configuration or replace the active production deployment during canary staging.
- Provision Docker, TLS termination, DNS, host firewall rules, or VPS secrets.
- Change application behavior, container runtime users, or the PostgreSQL data model.

## Decisions

1. **Build private AMD64 packages only for version-tag pushes.** Add a GitHub Actions workflow for `v*` tags, targeting `linux/amd64` and publishing `ghcr.io/y2ktan/aiasistent-server` and `ghcr.io/y2ktan/aiasistent-web` with the pushed version tag. Use the job-scoped `GITHUB_TOKEN` with `contents: read` and `packages: write`, and pin third-party actions to reviewed immutable revisions. Do not publish `latest`; the VPS selects a release by setting `IMAGE_TAG` to the version tag.

   Alternative considered: Publish on every `main` push. Rejected because the agreed production deployment unit is a versioned release, not an unreviewed branch build.

2. **Make the root Compose file the source-free deployment definition and move local builds to an overlay.** The root file references the two GHCR images and requires `IMAGE_TAG`. A separate `docker-compose.build.yml` supplies local build definitions for contributors; local commands, including `setup-local-ai.sh`, combine it with the root file. This avoids duplicating the full service configuration in a separate production Compose file while preserving local builds.

3. **Bundle migrations in the server image.** Build the server with the repository root as its context, update Dockerfile source paths, and copy `db/migrations` into `/app/migrations`. Remove the server and PostgreSQL migration bind mounts from the deployment Compose file; migrations are applied by the Go server, while PostgreSQL data remains in the existing named volume.

   Add a root `.dockerignore` for this wider build context so secrets, Git metadata, and unrelated application files are not sent to the server image builder.

   Alternative considered: Keep the migrations bind-mounted on the VPS. Rejected because it requires carrying the source tree or separately synchronizing migration files, contrary to source-free deployment.

4. **Separate registry permissions by role.** The Actions job can publish packages but does not pass its token into build arguments or image layers. The VPS authenticates to GHCR with read-only package access granted to the private packages; no write-capable credential is installed there.

5. **Leave host configuration external.** Keep secrets in the VPS `.env` or its environment, require an explicit `IMAGE_TAG`, and document Docker Engine/Compose prerequisites and the production values for `WEB_ORIGIN`, `COOKIE_SECURE`, `ICE_PUBLIC_IP`, and firewall ports. Bind the web and server HTTP ports to host loopback for a TLS reverse proxy; publish the ICE TCP/UDP port for WebRTC. The local build overlay is not used on the VPS.

6. **Separate build, publish, and stage operations into explicit scripts.** `scripts/build-amd64.sh` builds both images locally with `linux/amd64` and a required version tag. `scripts/publish-ghcr.sh` pushes those already-built tags and prompts for registry credentials without placing them in arguments. `scripts/upgrade.sh` runs locally, copies only the deployment Compose file and its own remote mode to the VPS, then invokes its remote canary flow over SSH. Publishing and deployment remain separate, reviewable actions.

7. **Make canary staging non-destructive and data-isolated.** The remote upgrade flow requires an affirmative backup confirmation, creates a timestamped mode-0600 PostgreSQL custom-format dump outside the Compose volumes, and restores it into a separate Compose project with its own PostgreSQL volume and database name. The local script copies the current Compose file as `canary-compose.yml`; it preserves the production Compose file and environment. The canary uses a selected image tag and distinct loopback-bound web, API, and ICE ports. It may be labeled for a subdomain, but the script only prints the reverse-proxy/DNS values for the operator; it does not edit the live proxy, switch traffic, stop production, or remove volumes. Existing migrations use `IF NOT EXISTS` or guarded constraints, so rerunning them against the cloned current schema is supported.

   Alternative considered: Replace the production stack in place and use the backup only for rollback. Rejected because this cannot validate the new version without an outage and risks changing production before the operator accepts the canary.

## Risks / Trade-offs

- [The default Compose file will pull private images rather than build locally] → Keep and document the local build overlay, and update existing local development commands to include it.
- [A server image built from the repository root has a broader build context] → Add a root `.dockerignore` that excludes credentials, Git metadata, and unrelated files, and copy only the server inputs and migrations needed by the build.
- [A VPS with an invalid package credential cannot pull a release] → Document the read-only token and package-access requirements; fail clearly when the pull is unauthorized.
- [A release may apply database migrations that an older binary cannot use] → Preserve the PostgreSQL volume, recommend a backup before upgrade, and only roll back to a binary compatible with the applied schema.
- [A database dump contains sensitive user and application data] → Create it only after explicit confirmation, use a private backup directory and mode-0600 files, retain it after failures, and never transfer it to the local workstation.
- [Canary consumes additional disk, memory, and host ports] → Show selected resources and ports before startup; require the operator to stop and remove only the named canary project explicitly after review.
- [A subdomain needs proxy and DNS configuration outside the application] → Print the canary's loopback upstreams and expected hostname; leave the production proxy configuration untouched.

## Migration Plan

1. Configure the repository's GHCR package access and push a `v*` tag to publish both AMD64 images.
2. On the VPS, install Docker Engine and the Compose plugin, grant a read-only GHCR credential access to both private packages, and provide a production `.env` with the selected `IMAGE_TAG`.
3. Copy the deployment Compose file and environment file to the VPS, then pull and start the services. Verify container health and application access before removing any prior deployment.
4. For validation, run the SSH canary upgrade script, review its backup path and health checks, and configure a test subdomain/port at the proxy manually if desired. The canary database and volume are isolated from production.
5. To roll back an accepted in-place release, change `IMAGE_TAG` to the previous compatible version and pull/recreate the application services. Do not remove the production PostgreSQL volume. Canary cleanup is a separate, explicit operator action.
