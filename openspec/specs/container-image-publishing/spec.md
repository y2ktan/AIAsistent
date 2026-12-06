# Container Image Publishing Specification

## Purpose

Defines a repeatable, secure way to publish the application containers and deploy them from private registry images on supported Linux VPS hosts.

## Requirements

### Requirement: Version-tagged private application image publication
The release pipeline SHALL publish the server and web application images as private GHCR packages for the Linux AMD64 platform when a version tag is pushed.

#### Scenario: Version tag is published
- **WHEN** a version tag is pushed to the repository
- **THEN** the server and web images are built for `linux/amd64` and pushed to their corresponding private GHCR packages with that version tag

#### Scenario: Publishing workflow accesses GHCR
- **WHEN** the release pipeline publishes the images
- **THEN** it uses only the repository-read and package-write permissions required to build and publish, and does not include registry credentials in either image

### Requirement: Source-free Compose deployment
The deployment Compose configuration SHALL run the matching published server and web images without requiring application source files on the VPS, while preserving application configuration and database data outside the images.

#### Scenario: VPS deploys a published version
- **WHEN** an operator supplies the deployment environment and version tag on a supported VPS
- **THEN** Compose pulls and starts the matching server and web images without building from a source checkout, and the server applies its bundled database migrations

#### Scenario: Database persists across image upgrades
- **WHEN** the server or web image is upgraded to another published version
- **THEN** PostgreSQL data remains in its persistent volume and deployment secrets remain external to the images

### Requirement: Least-privilege private image access
Private application images SHALL be published and pulled using credentials scoped to the required registry actions, and the VPS SHALL NOT require package-write permission.

#### Scenario: VPS pulls private images
- **WHEN** the VPS pulls an application image from GHCR
- **THEN** it authenticates with read-only package access and can deploy without a source checkout or registry write credentials

### Requirement: Operator-driven staged image upgrades
The deployment tooling SHALL support building and publishing a selected AMD64 image version and staging it remotely without replacing the active production deployment.

#### Scenario: Operator builds and publishes a release
- **WHEN** an operator selects a version tag and runs the build and publish scripts
- **THEN** both application images are built for `linux/amd64` and pushed to their private GHCR packages under that tag

#### Scenario: Operator stages a canary deployment
- **WHEN** an operator runs the SSH upgrade script and confirms a backup
- **THEN** the script creates a protected database backup, restores it into an isolated canary database, pulls the selected images, and starts the canary on operator-selected alternate ports or a subdomain while the production deployment remains unchanged

#### Scenario: Operator declines backup or canary staging fails
- **WHEN** the operator declines the required backup or the backup, restore, image pull, or canary health check fails
- **THEN** the script stops without changing production services or deleting production data, and reports the failure and location of any completed backup
