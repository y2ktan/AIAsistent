# Proposal

## Why

The current Compose stack builds the application from a source checkout and bind-mounts database migrations, which prevents deploying from published images alone. A private, versioned AMD64 image release path will let a Hostinger VPS running a supported Ubuntu LTS on x86_64 pull and run the application without carrying the source tree or a write-capable registry credential.

## What Changes

- Add a GitHub Actions workflow that publishes the Go server and Next.js web images to private GHCR packages on version-tag pushes.
- Build and publish Linux AMD64 images with least-privilege workflow permissions and reproducible version tags.
- Include database migrations in the server image and update Compose to pull the versioned images without source bind mounts.
- Document VPS prerequisites, GHCR read-only authentication, environment configuration, and pull/start commands.
- Preserve the existing non-root container users and runtime hardening.

## Capabilities

### New Capabilities
- `container-image-publishing`: Publish and deploy versioned, private application images through GHCR on supported AMD64 Linux hosts.

### Modified Capabilities

None.

## Impact

- `.github/workflows/` for the version-tag publishing workflow.
- `server/Dockerfile`, root `.dockerignore`, and Compose files for migration packaging, safe build context, and image-based deployment.
- README deployment instructions and the environment example for VPS configuration.
- GitHub Actions permissions and GHCR package access; no application API or database schema changes.
