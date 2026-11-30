# Design

## Context

`HandleUpdateVoiceLanguages` validates and persists the shared language settings, then returns success. Hosted synchronization currently compiles a server-managed prompt from the assistant persona, system instructions, and optionally enabled Agent Skills; it patches and verifies that prompt on the configured agent. Hosted mode currently leaves language and voice behavior dashboard-managed, and its settings UI describes the local language list as backend-only.

The admin language card remains editable in hosted mode. Its save handler already surfaces API error messages, while the hosted configuration's existing synchronization action can be used to retry a prompt update.

## Goals / Non-Goals

**Goals:**
- Carry the saved default language into the hosted agent as prompt guidance for an unclear or unsupported user language.
- Continue responding in other languages the hosted agent supports and leave its voice, TTS model, and dashboard language configuration untouched.
- Persist valid admin language settings before attempting hosted synchronization and make partial failure explicit.
- Avoid remote updates unless `elevenlabs_agent` is the active mode.

**Non-Goals:**
- Synchronize the application's supported-language list or per-language voice assignments to ElevenLabs.
- Change cascaded/realtime language resolution, hosted turn-taking, or hosted session behavior on an already-connected call.
- Add a database field or migration for the default language; it already exists in the voice-language settings.

## Decisions

1. **Express the default in the existing server-managed hosted prompt.** Load the effective voice-language settings when compiling a hosted prompt and add a distinct preferred-default-language instruction. Tell the agent to answer in the user's language when it can, and use the configured default as fallback/preference otherwise. Do not patch a provider language or voice field: a language field may constrain multilingual behavior, while the prompt is already the application's supported server-side policy channel.

   Alternatives considered: changing the dashboard's language field could alter its supported-language behavior; sending a client-side override would violate the hosted boundary and expose policy to a client. Both are rejected.

2. **Reuse hosted prompt synchronization and verification.** Ensure the hosted resource sync path includes the current default even when Agent Skill synchronization is disabled. When an administrator saves voice-language settings while hosted mode is active, persist first, then synchronize the prompt; when hosted mode is inactive, save only locally. Existing hosted resource synchronization remains the retry path.

3. **Report partial failure without rolling back local settings.** If the hosted update or verification fails after the local save, return an explicit error stating that local language settings were saved but hosted synchronization failed. Keep the error visible through the existing admin notice flow; do not claim remote success. This avoids pretending a local database save and a provider update are atomic.

4. **Keep the default in the server-to-server path.** Read the persisted default when compiling the hosted prompt; do not add it to hosted browser access responses or client-side overrides. Continue using the existing hosted prompt size limit and safe provider error handling.

## Risks / Trade-offs

- [The hosted model may not reliably follow prompt guidance for an unsupported language] → Keep the instruction explicit and concise; cover prompt construction with tests and verify multilingual/fallback behavior against the configured hosted agent before release.
- [A provider outage leaves local and hosted settings temporarily divergent] → Return a clear partial-failure result and let administrators retry through the existing hosted synchronization action.
- [Concurrent admin changes could race while a hosted prompt is being synchronized] → Serialize language-save synchronization with the existing hosted admin synchronization lock and read the latest persisted default before building the prompt.
