# Spec Delta

## Purpose

Defines a repeatable, secure way to publish the application containers and deploy them from private registry images on supported Linux VPS hosts.

## ADDED Requirements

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
