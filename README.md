# Aegis Voice — Secure WebRTC RAG Voice & Vision AI Assistant

Enterprise-grade, low-latency multimodal voice-and-vision AI assistant built with **Next.js (App Router)**, **Go (`pion/webrtc/v4`)**, and **PostgreSQL 16 + `pgvector`**.

## Architecture

- **`web/` (Next.js + TypeScript + Tailwind CSS)**:
  - `/` — Immersive 60fps WebGL/Three.js audio-reactive voice & camera assistant with live PiP self-view, kinetic captions, and expandable RAG citations.
  - `/login` — Credential login and one-time initial administrator bootstrap flow.
  - `/admin` — Role-gated governance console for Users & Roles, RAG Knowledge Base, AI Agent Configuration (write-only encrypted secrets), MCP Servers, Agent Skills, and Security Audit Logs.
- **Audio Focus** is enabled by default and can be toggled in **`/admin` → AI Agent**. It isolates near-field speech with browser voice-isolation capture hints, speech-band Web Audio filtering, adaptive ambient-noise VAD, and downstream gating before audio is sent over WebRTC. `realtime` sessions also request provider-side `near_field` input noise reduction.
  - Authenticated callers receive only the non-secret `assistantName` and `audioFocusEnabled` fields from `GET /api/v1/rtc/config`; provider credentials and full admin configuration remain admin-only.
- **`server/` (Go + Pion WebRTC)**:
  - DTLS-SRTP Opus audio & VP8/H.264 video tracks + ordered `events` SCTP data channel.
  - Dual-mode `SessionAgent` (`realtime` WebSocket bridge & `cascaded` OpenAI-compatible STT → Vision/RAG/Agent Skills/MCP LLM → Streaming TTS); skills are progressively loaded as playbooks and external operations remain restricted to allowlisted MCP tools.
  - AES-256-GCM secret vault, Argon2id password hashing, rotating `HttpOnly; Secure; SameSite=Strict` sessions, CSRF + Origin validation, SSRF-safe outbound dialer, and token-bucket rate limiters.
- **`db/migrations/` (PostgreSQL + `pgvector`)**:
  - HNSW cosine similarity index (`vector_cosine_ops`) for RAG document chunks, plus `users`, `sessions`, `signaling_tokens`, `documents`, `agent_configs`, `mcp_servers`, `agent_skills`, and `audit_logs`. Migration `000008` adds extracted document text and separate ElevenLabs hosted-sync tracking without changing local document readiness.

## Agent Skills and MCP Governance

Administrators can upload declarative Agent Skills from **`/admin` → Agent Skills**. A skill is a Markdown `SKILL.md` (uploaded with a `.md` or `.markdown` extension) with `name` and `description` YAML frontmatter, or a `.zip` bundle containing `SKILL.md` and optional UTF-8 text references (`.md`, `.markdown`, `.txt`, `.json`, `.yaml`, or `.yml`). Optional `allowed-tools` frontmatter lists MCP tool names used by the playbook. ZIP bundles may place `SKILL.md` at the archive root or inside one top-level folder.

Uploads are limited to 2 MB compressed, 4 MB expanded, and 32 files. The server validates paths and text content, stores reference files in PostgreSQL, and never executes uploaded content. Re-uploading a skill with the same normalized name updates its content while preserving its identifier and enablement state. Administrators can inspect instructions and reference paths, check MCP tool readiness, enable or disable skills, and delete them. Disabled skills are omitted from agent discovery.

Both `realtime` and `cascaded` agents receive a compact catalog of enabled skill names and descriptions. The model loads relevant instructions with the built-in `load_skill` tool and reads listed references with `read_skill_file`. Skills guide analysis and MCP tool selection but cannot override system security rules or MCP allowlists. MCP tools are exposed only when their server is enabled and each tool is allowlisted; discovered descriptions and input schemas are passed to the model, with colliding tool names routed to their originating server. Tool calls are bounded to six per turn.

The admin API endpoints are:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/admin/skills` | List skill metadata, instructions, and reference paths |
| `POST` | `/api/v1/admin/skills` | Upload a `.md`, `.markdown`, or `.zip` package as multipart field `file` |
| `PATCH` | `/api/v1/admin/skills/{id}` | Enable or disable a skill with `{"enabled": true}` |
| `DELETE` | `/api/v1/admin/skills/{id}` | Delete a skill |

These endpoints require an authenticated administrator and CSRF validation; uploads are rate-limited. Upload, update, and delete actions are written to the security audit log. MCP server enablement, tool descriptions, and per-tool allowlists are managed in **`/admin` → MCP Servers**.

## Environment Variables

Copy `.env.example` to `.env` (never commit `.env` or secret artifacts; `.gitignore` excludes `.env`, `.env.*`, `*.pem`, `*.key`):

```bash
cp .env.example .env
```

| Variable | Description |
| --- | --- |
| `POSTGRES_USER` | PostgreSQL username (no hardcoded default) |
| `POSTGRES_PASSWORD` | PostgreSQL password (no hardcoded default) |
| `POSTGRES_DB` | PostgreSQL database name |
| `IMAGE_TAG` | Required image version; use a published version tag on a VPS and `local` only with the local build override |
| `MASTER_ENCRYPTION_KEY` | 32-byte key (64 hex chars or 32-byte base64) used for AES-256-GCM encryption of AI API keys and MCP auth headers |
| `ADMIN_BOOTSTRAP_TOKEN` | One-time secret token required to register the very first `admin` account when `users` is empty |
| `SERVER_PORT` | Go backend HTTP port (default `8080`) |
| `SERVER_HOST_PORT` | Loopback host port for the Go backend (default `8080`) |
| `WEB_HOST_PORT` | Loopback host port for the web app (default `3000`) |
| `WEB_ORIGIN` | Allowed browser origin for CSRF `Origin` verification (default `http://localhost:3000`) |
| `HOSTED_MCP_PROXY_BASE_URL` | Optional public HTTPS origin routed directly to the Go backend's `/api/v1/hosted-mcp/{id}` endpoint; required for hosted MCP proxy mode, never inferred from browser headers or `WEB_ORIGIN` |
| `COOKIE_SECURE` | Set `true` in HTTPS production environments (`false` only for local HTTP dev) |
| `ALLOW_PRIVATE_AI_ENDPOINTS` | Set `false` in production to block SSRF to RFC1918/loopback/metadata IPs; set `true` only for local self-hosted AI/MCP endpoints |
| `ICE_UDP_MUX_PORT` | Single deterministic UDP/TCP port for Pion WebRTC ICE muxing (default `8443`) |
| `ICE_BIND_IP` | Host address for the ICE TCP/UDP port (default `0.0.0.0`) |
| `ICE_PUBLIC_IP` | Optional public IPv4/IPv6 advertised in ICE candidates when behind NAT |
| `STUN_URLS` | Comma-separated STUN server URLs (default `stun:stun.l.google.com:19302`) |
| `BACKEND_INTERNAL_URL` | Internal URL used by Next.js BFF to reach the Go backend (default `http://server:8080`) |

## PDF Extraction and OCR

The server image includes Poppler (`pdftotext`, `pdftoppm`) and Tesseract with English and Simplified/Traditional Chinese language data. Running the Go server directly during local development requires those executables and language packs on `PATH`; on Debian/Ubuntu install them with:

```bash
sudo apt-get install poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-chi-sim tesseract-ocr-chi-tra
```

The Docker Compose server image installs these runtime dependencies automatically.

## Publish to GHCR and Deploy on a Hostinger VPS

The publishing workflow builds private `linux/amd64` server and web images when a `v*` version tag is pushed. The root Compose file deploys those images; it does not need the application source tree. The instructions below assume a Hostinger VPS running a supported Ubuntu LTS x86_64 image. In hPanel, choose a currently supported LTS (Ubuntu 26.04 LTS if offered, otherwise Ubuntu 24.04 LTS) and confirm `uname -m` reports `x86_64`.

> **Ubuntu 25.10 is end-of-life.** Do not use it for a new production deployment. If the existing VPS runs 25.10, plan a migration to a supported LTS. Reinstalling the OS in hPanel can erase the VPS disk: take and verify an off-VPS PostgreSQL backup and copy required configuration before reinstalling. Do not assume an in-place upgrade preserves Docker volumes.

### 1. Publish a version

The recommended publisher builds both `linux/amd64` images in GitHub Actions when a semantic version tag is pushed. From a workstation with the repository checked out, commit and push the release commit to `main`, then create and push a semantic version tag:

```bash
git switch main
git pull --ff-only origin main
git tag -a v1.0.0 -m "Release v1.0.0"
git push origin v1.0.0
```

The `Publish container images` GitHub Actions workflow runs for `v*` tags and publishes:

- `ghcr.io/y2ktan/aiasistent-server:v1.0.0`
- `ghcr.io/y2ktan/aiasistent-web:v1.0.0`

Wait for the workflow to succeed for both images in the repository's **Actions** tab. In **Packages**, confirm both packages are private and that the deployment GitHub account has read access. The workflow uses its repository-scoped `GITHUB_TOKEN` with `contents: read` and `packages: write`; do not create or store a publishing token on the VPS.

For a manual workstation build/publish instead, use the separate scripts and do not also publish the same version tag through Actions:

```bash
./scripts/build-amd64.sh v1.0.0
./scripts/publish-ghcr.sh v1.0.0
```

The publisher prompts for a GitHub username and a token with `write:packages`; it uses a temporary Docker credential directory and removes it when finished. Do not pass the token as a command argument or commit it.

### 2. Prepare Docker on the VPS

Connect to the server using the SSH details in Hostinger hPanel. If Docker Engine and the Compose plugin are not already installed, install them from Docker's official Ubuntu repository:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg \
  -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc" \
  | sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker version
sudo docker compose version
```

The architecture should be `amd64`. Keep using `sudo docker` consistently below so the registry login and Compose commands use the same Docker credential store.

### 3. Copy deployment files and configure the release

The VPS needs the production Compose file and its own `.env`; pulling images by itself does not configure or start the application. No application source checkout is required on the VPS.

On the VPS, create a private deployment directory:

```bash
mkdir -p ~/aegis-deploy
chmod 700 ~/aegis-deploy
```

From the repository root on the workstation (not in the VPS console), copy the production Compose file and the example environment template:

```bash
scp docker-compose.yml .env.example YOUR_SSH_USER@YOUR_VPS_IP:~/aegis-deploy/
```

On the VPS, create the private `.env` from the template and edit it:

```bash
cd ~/aegis-deploy
cp .env.example .env
chmod 600 .env
nano .env
```

Set the environment values in `.env`, using the actual release tag and domain. Generate separate random values for the database password, encryption key, and one-time bootstrap token; never reuse the example placeholders:

```bash
openssl rand -hex 32
openssl rand -hex 32
openssl rand -base64 24
```

Include the variables from `.env.example`. For production, set `IMAGE_TAG` to the exact version tag whose GHCR publish workflow succeeded (for example, `v1.1.0`), `WEB_ORIGIN` to the HTTPS site origin, `COOKIE_SECURE=true`, and `ALLOW_PRIVATE_AI_ENDPOINTS=false`. Do not leave `IMAGE_TAG=local`: that tag is for local source builds and is not published to GHCR. Set `ICE_PUBLIC_IP` to the VPS public IP when needed for WebRTC connectivity. Set `HOSTED_MCP_PROXY_BASE_URL` to the public HTTPS origin if hosted MCP proxy mode will be used. Keep `.env` readable only by the deployment administrator; do not commit or bake it into an image.

### 4. Configure HTTPS and firewall

Point a DNS name (for example `voice.example.com`) at the VPS. Install a TLS reverse proxy on the host (such as [Caddy](https://caddyserver.com/docs/install#debian-ubuntu-raspbian)) and configure it to send normal web traffic to `127.0.0.1:3000` and `/api/v1/hosted-mcp/*` to `127.0.0.1:8080`. Example Caddy site:

```caddyfile
voice.example.com {
    handle /api/v1/hosted-mcp/* {
        reverse_proxy 127.0.0.1:8080
    }
    handle {
        reverse_proxy 127.0.0.1:3000
    }
}
```

Set `WEB_ORIGIN` and (if used) `HOSTED_MCP_PROXY_BASE_URL` to `https://voice.example.com`. In the Hostinger firewall and any host firewall, allow SSH (`22/tcp`, preferably only from your admin IP), HTTPS proxy traffic (`80/tcp` and `443/tcp`), and the configured ICE port (`8443/tcp` and `8443/udp` by default). Compose binds web/server HTTP ports `3000` and `8080` to loopback; do not expose them publicly. Ensure DNS and ports 80/443 are reachable for TLS certificate provisioning.

### 5. Pull and start the private images

For an existing VPS, first make sure you have a current PostgreSQL backup. After the `Publish container images` workflow succeeds for the release tag, edit `~/aegis-deploy/.env` and change only `IMAGE_TAG` to that exact tag. Do not proceed with the update unless both server and web images were published successfully.

Create a GitHub **personal access token (classic)** for the deployment account with only **`read:packages` access** and ensure that account has read access to both private packages. Authenticate on the VPS without putting the token in shell history:

```bash
cd ~/aegis-deploy
nano .env
read -rsp "GitHub token: " GHCR_TOKEN
printf '\n'
printf '%s' "$GHCR_TOKEN" \
  | sudo docker login ghcr.io --username YOUR_GITHUB_USERNAME --password-stdin
unset GHCR_TOKEN
sudo docker compose config --images
sudo docker compose pull &&
  sudo docker compose up -d --remove-orphans &&
  sudo docker compose ps &&
  sudo docker compose logs --tail=100 server web
```

Run the Compose commands from `~/aegis-deploy`, where both `docker-compose.yml` and `.env` are located. If Compose reports `no configuration file provided`, change to that directory or pass `-f /path/to/docker-compose.yml`. `docker compose config --images` should show the server and web images with the selected published tag, not `:local`. The `&&` chain stops the rollout if pulling fails; keep the existing containers running, check the tag and Actions publish workflow, and retry only after both images are available. Confirm `server` and `web` are healthy and the site loads over HTTPS. After a successful update, `sudo docker logout ghcr.io` is optional; log in again before the next private image pull. The app containers continue to run as their Dockerfile-defined non-root users.

### 6. Stage and verify a canary upgrade

The SSH upgrade script runs from the workstation repository checkout. It copies the canary Compose file and script to `~/aegis-deploy` on the VPS; it does not overwrite the production Compose file or copy application source or the workstation's `.env`. The existing production `.env` and Compose deployment must already be in that directory. The SSH account needs Docker access (directly or through `sudo`) and permission to read the private packages.

```bash
VPS_SSH_TARGET=YOUR_SSH_USER@YOUR_VPS_IP ./scripts/upgrade.sh
```

The remote script asks for the published version, distinct loopback API/web ports, an ICE port, and optionally a canary hostname. It then requires confirmation before creating a mode-0600 PostgreSQL custom-format backup under `~/aegis-deploy/backups/`. It prompts for a GitHub username and a temporary `read:packages` token to pull the private images. If you decline or any backup, restore, pull, or health check fails, production stays running; any completed backup and partial canary resources are retained for inspection.

The canary uses a separate Compose project, database name, and PostgreSQL volume restored from the backup. Its defaults are API `127.0.0.1:18080`, web `127.0.0.1:13000`, and ICE `18443/tcp+udp`; the script rejects ports that match the corresponding production ports. No production proxy, DNS, services, or volumes are changed. Without a hostname, test locally with an SSH tunnel, for example:

```bash
ssh -L 13000:127.0.0.1:13000 -L 18080:127.0.0.1:18080 YOUR_SSH_USER@YOUR_VPS_IP
```

For browser testing on a canary subdomain, point a separate test DNS name at the VPS and manually configure TLS/reverse-proxy routes to the canary ports printed by the script (web traffic to the selected web port and `/api/v1/hosted-mcp/*` to the selected API port). Configure the matching ICE TCP/UDP port in the firewall if testing WebRTC. Do not replace the production proxy route until you have reviewed the canary and separately planned a production deployment.

After review, stop the canary containers only when no longer needed, using the printed deployment directory and Compose project name:

```bash
sudo docker compose \
  --env-file "CANARY_DIRECTORY/.env" \
  -p "CANARY_PROJECT" \
  -f ~/aegis-deploy/canary-compose.yml \
  down
```

Replace `CANARY_DIRECTORY` with the full canary directory path printed by the script (without its trailing slash), and `CANARY_PROJECT` with the printed Compose project name. Do not use `docker compose down -v`: the canary database volume and timestamped backup are deliberately preserved. Production promotion and rollback remain separate operator actions; back up production first and only roll back to a server version compatible with migrations already applied.

PDF extraction supports up to 100 pages, a 10-minute processing timeout, and 10 MiB of extracted text. Scanned PDFs use local Tesseract OCR.

For a failed PDF, open **`/admin` → RAG Knowledge**, review the sanitized extraction error, and choose **Replace PDF** on that row. The corrected PDF is processed locally and its source bytes are not retained; invalid replacements leave the failed record unchanged. After it reaches `ready`, hosted synchronization follows the saved application RAG policy.

**Embedding setup and retry:** Local RAG indexing needs an OpenAI-compatible embedding endpoint, model, and provider API key. Configure these in **`/admin` → AI Agent** using **Embedding Base URL**, **Embedding Model**, and **Provider API Key**; these controls remain available in hosted mode while local speech settings stay hidden. The provider key is write-only, and leaving it blank keeps the saved key. Save with **Save Encrypted Config** without switching conversation modes. In **RAG Knowledge**, failed documents with retained extracted text offer **Retry indexing** after the embedding settings are corrected. Older failed records without retained text show re-upload guidance; PDFs can use **Replace PDF**, while other sources must be uploaded again.

## Local Ollama Setup

Run `./setup-local-ai.sh` to configure the local AI stack. Its default LLM is `qwen3.8:latest`; override it with `OLLAMA_LLM_MODEL=<model-name> ./setup-local-ai.sh`. The script pulls the model if needed and updates the default agent configuration.

## One-Time Admin Bootstrap Flow

1. Generate strong random secrets for `MASTER_ENCRYPTION_KEY` (`openssl rand -hex 32`) and `ADMIN_BOOTSTRAP_TOKEN` (`openssl rand -base64 24`).
2. Start the local stack with `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.
3. Navigate to `http://localhost:3000/login`. When zero users exist in the database, the UI presents the **Initial Admin Bootstrap** form.
4. Enter the `ADMIN_BOOTSTRAP_TOKEN`, your admin email, and a strong password (minimum 12 characters).
5. Once the first admin is created, the bootstrap endpoint permanently disables itself (`409 Conflict` on any subsequent attempt). No default credentials are ever seeded.

## Pion WebRTC UDP Mux Port Settings

To avoid exposing thousands of ephemeral UDP ports in Docker, Pion's `SettingEngine` is configured with a single-port `ICEMux` (`ICE_UDP_MUX_PORT=8443` by default) and TCP ICE fallback on the same port (`8443/udp` and `8443/tcp` in `docker-compose.yml`). When deploying behind a cloud firewall or NAT, open `8443/udp` and `8443/tcp` and set `ICE_PUBLIC_IP` to your host's reachable public IP.

## Wake-Name, Pause, and Direct-Question Voice Gating

Voice sessions are designed for noisy rooms with background talkers and frequent thinking-out-loud pauses:

- **Configurable Assistant Name & Wake Aliases (`/admin` → AI Agent)**:
  - **Assistant Name** defaults to `Aegis` and can be customized to any non-empty English or Chinese name (up to 64 characters, such as `Jarvis` or `小智`).
  - **Wake Aliases** accept optional comma-separated English or Chinese alternate names (for example `小智, Aegis`), with automatic Simplified/Traditional Chinese character equivalence and STT vocabulary hinting.
  - The active primary `assistantName` is rendered on the `/` home page header and assistant transcript speaker badges.
- **Strict Wake-Name Gate & Name-Verified Barge-In**:
  - Speech that does not begin with a configured wake name or alias (optionally preceded by a brief greeting like `"hey"`, `"hi"`, `"喂"`, or `"你好"`) is silently discarded without interrupting active `retrieving`, `thinking`, or `speaking` states and without appearing in live captions.
  - Interrupting an in-progress assistant reply (`barge_in`) requires addressing the assistant by a configured wake name or alias.
- **Pause Tolerance & Direct-Question Gate**:
  - Client and server VAD hold active speech segments across pauses up to `2.5s`, and wake-addressed statements remain armed silently for up to `15s` across multi-clause thinking pauses without emitting filler acknowledgements (`"got it"`, `"mm-hmm"`, `"okay"`).
  - Both `cascaded` and `realtime` voice sessions generate a spoken reply only after the wake-addressed turn includes a direct question (English, Mandarin, Cantonese, or Malay).

## Voice Languages

Configure supported spoken languages in **`/admin` → AI Agent → Voice languages**:

- **Initial languages**: On a fresh install, English (default), Mandarin Chinese, Cantonese, and Malay are listed.
- **Default language rules**: Exactly one language must be marked as the default, and the default language must have an assigned voice. You cannot remove the default language until you select another default.
- **Per-language voices & fallback**: In `cascaded` mode, replies are spoken using the voice assigned to the reply's language. If a user speaks an unsupported language—or a supported language with no assigned voice—the assistant answers in the default language and notifies the user once per session that it cannot reply in that language.
- **Cantonese & Malay voices**: The bundled local Kokoro TTS engine provides English and Mandarin voices (`af_heart`, `zf_xiaoxiao`) out of the box. To speak Cantonese or Malay instead of falling back to the default language, configure a TTS engine that provides voices for them and assign those voice names in `/admin`.

## ElevenLabs Speech Provider

In **`/admin` → AI Agent**, cascaded sessions can use the existing OpenAI-compatible speech services or ElevenLabs for both STT and TTS. The LLM remains on its separately configured provider. New sessions use the saved selection; active sessions keep their starting provider.

- Enter the ElevenLabs API key only in the administrator form. The backend encrypts it separately and read responses show a masked preview containing only the final five characters. Leaving the field blank preserves the saved key; non-empty keys must contain more than five characters.
- Defaults are `scribe_v3` for STT and `eleven_flash_v2_5` for low-latency TTS. These models remain editable. The configured account is responsible for model availability and usage charges.
- Voice assignments are provider-specific. Discover available ElevenLabs voice IDs in `/admin`, or enter an ID manually when discovery is unavailable. Local voice names are never reused automatically as ElevenLabs IDs.
- ElevenLabs sends speech and generated text to an external cloud service. Errors remain visible and do not silently fall back to the local provider. Rotate a key by entering a replacement in `/admin`; do not place credentials in source, `.env` examples, logs, or tickets.
- Failed synthesis returns the call to listening and preserves the text reply. Payment/access failures do not retry other voices: HTTP 402 prompts you to check subscription, credits, and configured-voice access, but does not by itself prove a subscription problem. An audio response containing no speech packets is also reported as a failure.
- If the browser rejects reply-audio playback, the call shows a playback error instead of hiding it. Turn the speaker off and on to retry playback.
- Scribe supports Cantonese, but `eleven_flash_v2_5` does not list Cantonese in its model language list. Leave Cantonese without an ElevenLabs voice or choose a verified compatible model/voice before assigning it.

## Native Mobile Audio Routing

Capacitor iOS and Android builds provide an in-call receiver/loudspeaker control on phones. Supported browsers also offer a best-effort audio-output picker during calls; browser device selection cannot guarantee routing to the handset loudspeaker. Platform setup, support constraints, and the pending physical-device verification checklist are in [Native mobile audio routing](docs/native-mobile-audio-routing.md).

## Issues and Solutions

### ElevenLabs Hosted Agent (optional)

The `elevenlabs_agent` mode connects the browser directly to a private ElevenLabs agent. Unlike the cascaded ElevenLabs speech provider, the hosted agent owns speech recognition, turn-taking, RAG, model responses, and speech output. Existing `cascaded` and `realtime` settings remain saved when switching modes.

1. In the [ElevenLabs dashboard](https://elevenlabs.io/app/agents), configure a private, authentication-enabled agent. Supported workflows use `start`, `tool`, and `end` nodes with `unconditional`, `llm`, or `result` edge conditions. Server-side webhook tools and verified MCP references are supported; browser-client tools, standalone subagents/transfers, unknown nodes/conditions, schema overrides, and client overrides that can introduce tools or workflows remain rejected.
2. Select the LLM, supported languages, and retention policy in the dashboard. The hosted agent must already have language presets for languages whose application voice or greeting is configured. The application's **Voice languages** settings synchronize ElevenLabs voice IDs and optional localized first messages into those matching presets; a language without its own voice uses the configured default-language voice when available. The configured default-language greeting is used for the initial message, falling back to the English greeting; if neither is configured, the dashboard greeting is preserved. The application's default language is also sent as fallback guidance, without restricting other supported-language replies. The dashboard continues to own the supported-language set, LLM, and TTS model. Enable hosted RAG and verify indexing for dashboard-managed documents. Consult the [RAG guide](https://elevenlabs.io/docs/eleven-agents/customization/knowledge-base/rag), [language preset guide](https://elevenlabs.io/docs/eleven-agents/customization/voice/customization/language), and [current model options](https://elevenlabs.io/docs/eleven-agents/customization/llm); the reference Python guide's Gemini model, keyword dictionary, mock order lookup, and MP3 output are not this integration.
3. In `/admin` -> AI Agent, select hosted mode, enter the private agent ID, and configure the existing write-only ElevenLabs key. The key must permit agent read/update and conversation-token issuance, plus Knowledge Base create/delete/read and RAG-index creation when application document synchronization or tracked-entry cleanup is needed. Choose **Synchronize application RAG documents** and **Synchronize application Agent Skills** independently; both default to enabled. Test the configuration and use **Save Encrypted Config**. Hosted activation always synchronizes `assistantName`, the security preamble, `systemInstructions`, and the default-language fallback guidance; enabled local skills are included only when skill synchronization is enabled. Saving **Voice languages** while hosted mode is active synchronizes the configured voices and greetings as well. If the admin reports that settings were saved locally but hosted synchronization failed, retry with **Sync / retry hosted agent** on the **RAG Knowledge** tab. A successful connection test proves access and compatibility, not microphone playback or RAG grounding.
4. Start a call as an authenticated application user and ask a question covered by an indexed policy. Confirm both the spoken answer and transcript before relying on it.

Hosted MCP integrations default to **disabled**, including after migration `000009`. In `/admin` -> MCP Servers, discover tools, choose the explicit allowlist, and select **direct** or **proxy**. Direct registration requires a public HTTPS endpoint, every currently discovered tool to be allowlisted, and explicit consent to share its authentication with ElevenLabs. Proxy mode sends only a dedicated encrypted-at-rest proxy credential to ElevenLabs and keeps the upstream credential local; it exposes only current enabled/discovered/allowlisted tools. Configure `HOSTED_MCP_PROXY_BASE_URL` on the Go server and route `/api/v1/hosted-mcp/{id}` directly to that server with Authorization preserved, not through the browser-session Next.js BFF. The endpoint supports bounded initialization, tool listing, and tool calls, plus the initialization notification, with per-server bearer authentication, rate limits, and timeouts.

Provider-executed tools can send conversation-derived data externally, cause side effects, and incur charges; they do not start the local conversational tool loop. When application skill synchronization is enabled, enabled skills' `allowed-tools` references must exist in the validated hosted inventory. Prompt/Knowledge Base synchronization preserves dashboard workflows and unrelated tools. Application-managed MCP resources use a persisted creation intent and non-secret `request_meta` ownership marker (which may reach the upstream service); after ambiguous creation, retry recovers only a unique verified marker/configuration match and never blindly creates another resource. Review sanitized sync status and use **Retry hosted sync / cleanup** (`POST /api/v1/admin/mcp-servers/{id}/sync`). Failed or incomplete revocation retains a disabled ownership record until remote cleanup is verified. Unverifiable recovery may require administrator assistance. Disable and clean up managed integrations before changing the provider key or agent ID.

Hosted mode is initially **audio with optional application RAG and skills**: it has no runtime application skill/MCP bridge, camera input, or local citation panels. It does not run the backend's runtime language selection, but application-configured ElevenLabs voices and localized greetings are synchronized to existing dashboard language presets. The dashboard remains authoritative for supported languages, LLM, TTS model, turn-taking, and retention. Enabled Agent Skills are declarative prompt instructions, not callable tools. With application RAG synchronization enabled, `ready` documents in the app's admin workspace sync additively to the hosted Knowledge Base, preserving dashboard-managed documents. Uploads and reindexing trigger sync automatically. Deletion removes a tracked hosted copy even when application RAG sync is disabled, when credentials and ownership evidence exist. Local pgvector readiness is independent of hosted sync failures.

**Manual import is separate from outbound synchronization:** In `/admin` → **RAG Knowledge**, hosted mode lists only Knowledge Base documents attached to the configured agent. Select the documents to import; each is copied into local RAG and indexed with the configured embedding endpoint, model, and provider credential. Configure those embedding settings in `/admin` → **AI Agent** first; they remain available in hosted mode. Imports are snapshots, not a live mirror: explicitly re-importing refreshes the same local record from the current hosted content. Imported copies are excluded from outbound application sync, and deleting a local imported copy removes only its local document and chunks—it does not delete or detach the hosted source. Failed imports and indexing errors are shown per document; retry indexing when extracted text was retained, or re-import the source to retrieve its content again.

**Original-file downloads:** In the same hosted Knowledge Base list, use **Download original** for a `file` entry to save its source file. ElevenLabs does not provide an original binary for `text` or `url` entries, so those rows report that the original file is unavailable.

**Direct hosted uploads:** Use **Upload directly to ElevenLabs** in `/admin` → **RAG Knowledge** to upload PDF, DOCX, Markdown, or TXT files up to 20 MB to the configured agent. This sends the original bytes to ElevenLabs for hosted RAG and creates no local document, chunks, or embeddings; it works independently of **Synchronize application RAG documents**. Direct uploads remain attached when that local-sync toggle is disabled. The UI shows upload, attachment, and indexing status and retries against the saved provider document ID. If the provider create result is uncertain and no ID was received, reconcile the Knowledge Base in ElevenLabs before uploading again to avoid duplicates.

**Independent synchronization:** The admin API fields are `elevenLabsRagSyncEnabled` and `elevenLabsAgentSkillsSyncEnabled`. Omitted fields preserve saved values; explicit `false` disables that domain. Disabling RAG on a hosted save detaches only tracked application attachments, verifies dashboard attachment preservation, deletes and verifies each tracked Knowledge Base entry, then clears its local hosted state to `not_synced`. Local documents and chunks remain intact. With no tracked entries, disabling requires no Knowledge Base operation. Disabling skills rebuilds and verifies the base-only application prompt; it does not preserve a dashboard prompt in the application-owned prompt field, but leaves unrelated dashboard configuration untouched. Subsequent disabled-domain document or skill mutations stay local.

**Cleanup, retry, and re-enabling:** A failed cleanup or base-prompt verification prevents the policy save; the previously saved choice remains active. Partial remote cleanup cannot be rolled back automatically: verified removals are recorded individually, and repeating **Save Encrypted Config** targets the remaining tracked entries. Re-enable either checkbox and save to synchronize current ready documents or enabled skills again, including current tool-reference validation. **Sync / retry hosted agent** in RAG Knowledge (`POST /api/v1/admin/agent-config/sync`) always synchronizes the base prompt and selected MCP integrations, and only the enabled application domains. Disabled domains are reported as disabled, not failed; document rows retain last-known hosted state. Private-agent, workflow, tool, and MCP validation remain required even when both domains are disabled.

The app's strict wake-name, direct-question, 15-second thought buffer, 2.5-second VAD hold, name-verified interruption, and Audio Focus filtering graph do not run in hosted mode. ElevenLabs controls those conversation behaviors and determines voice barge-in using the hosted agent's turn-taking settings. While the agent speaks, **Silence Reply Locally to Speak** mutes playback on this device so you can take the floor; it does not cancel provider generation. If the provider does not yield, reply audio remains locally muted until you restore it with the speaker control. In loudspeaker mode, echo protection opens the microphone only after output is silent and the existing 600 ms quiet tail has elapsed. Speech and conversation data leave the application's backend boundary and may incur provider costs; review dashboard retention and call limits.

**Access and revocation:** The browser requests `POST /api/v1/elevenlabs/conversation-token` with an empty body or `{}`, its application cookie, a valid CSRF header, and Origin. The server validates its configured private agent/version, workflow, tool inventory, application MCP synchronization, and enabled skill references when skill synchronization is enabled before returning transient `conversationToken`, `conversationId`, `mode`, and `assistantName`. It never accepts a browser-selected agent or returns the API key. Responses are non-cacheable; do not store or log connection tokens. Invalid application authentication, CSRF/Origin, request limits, incompatible configuration, changed mode, and provider errors fail visibly without switching to a local mode.

The client ends calls on logout, navigation, disconnect, or detected authentication loss. Hosted calls recheck application authentication every 30 seconds and on foreground return. Server-side deactivation immediately denies further access, but the Go server cannot forcibly end an existing direct provider connection owned by an uncooperative browser. Browser timer suspension can delay detection; token expiry does not establish that an active call ends.

**Upgrade/rollback:** The additive migrations preserve existing modes, credentials, voices, and documents. Migration `000010` adds both synchronization policies with `NOT NULL DEFAULT TRUE`, including existing and zero-row configurations. Deploy backend and frontend together, then explicitly select the desired hosted policies. To roll back, select the previous mode before restoring older software. Keep the additive columns and expanded constraint; do not run a destructive down migration or copy credentials into scripts. Older binaries ignore the policy columns and return to always-enabled application synchronization: do not roll back while relying on disabled hosted synchronization unless that behavior is acceptable. Selecting cascaded ElevenLabs again requires its own configured default-language voice.

For microphone permission, connection, or playback failures, follow the visible error and explicitly retry. A new start never silently falls back to another mode.

**SDK media safety:** The pinned React/client SDK uses a tested, install-time patch to mute microphone tracks before publication and apply speaker volume before attachment. `npm ci` applies the patch fail-closed and copies the SDK worklet to a same-origin static asset; Docker includes both steps. Review and retest `web/patches/` before upgrading these dependencies. Do not replace this with a late React mute update, which can briefly transmit audio during connection.

### Restart Local STT and TTS

If voice transcription fails while using the local AI stack, restart only the STT and TTS services from the repository root. The local AI Compose file must be included:

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.local-ai.yml up -d --force-recreate stt tts
docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.local-ai.yml ps
```

This recreates STT and TTS without stopping the web app, backend, or database. If either service is not running, inspect its logs:

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.local-ai.yml logs --tail=100 stt tts
```
# build and re-run
```bash
docker compose \
  -f docker-compose.yml \
  -f docker-compose.build.yml \
  -f docker-compose.local-ai.yml \
  up -d --build

```

# full build and run
```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.local-ai.yml up -d --build
```