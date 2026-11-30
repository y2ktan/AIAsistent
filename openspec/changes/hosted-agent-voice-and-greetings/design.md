# Design

## Context

See `proposal.md` for the motivation and `specs/` for the required behavior. Voice-language rows already persist provider-specific voice IDs, but the hosted sync currently updates only the server-managed prompt and default-language guidance. The admin voice-language API saves the full list transactionally, and the hosted conversation-token endpoint rejects client-supplied configuration overrides.

The ElevenLabs Agents API supports language presets with per-language first messages and voice overrides. The existing hosted sync path already uses a server-held credential and reads the provider agent before applying partial updates.

## Goals / Non-Goals

**Goals:**
- Persist optional greeting text with each supported language.
- Synchronize only the language-specific voice and greeting fields needed by hosted sessions.
- Keep hosted settings server-managed, validated, and retryable when provider synchronization fails.

**Non-Goals:**
- Change the hosted agent's model, turn-taking, interruption behavior, or TTS model.
- Add or remove languages from the hosted agent's dashboard-managed supported-language set.
- Change an already-connected conversation when administrators save settings.

## Decisions

1. **Store greetings in the existing voice-language settings.** Add an optional greeting field to each language entry and a database column with an empty-string default. This keeps the greeting aligned with its language and preserves existing installations without requiring administrators to populate new values. Blank greetings remain valid.

2. **Use server-side language-preset synchronization.** On hosted synchronization, merge only the application-managed first-message and voice values into the corresponding existing ElevenLabs language presets. Use the assigned voice for each configured language and the configured default-language voice when its assignment is empty. If both assignments are empty, leave that language's dashboard voice untouched. Preserve the agent's other language settings, prompt, and dashboard-owned conversation configuration. Do not accept voice or greeting values from the conversation-token request.

   Alternatives considered: A single global voice update cannot satisfy per-language voice assignments. Browser-provided voice overrides would bypass the server-owned configuration boundary and would not reliably cover hosted language presets.

3. **Resolve the opening greeting from saved settings.** Use the configured default language's greeting for the initial hosted message; if it is blank, use the saved English greeting. If English is also blank, leave the provider's existing first message untouched for backward compatibility. Changes apply to new sessions after successful synchronization.

4. **Persist locally before remote synchronization.** Extend the existing admin save and hosted retry paths to synchronize the current language presets under the hosted-admin lock. If the provider update or its verification fails, retain valid local settings and report an explicit partial failure that can be retried.

5. **Keep the host's supported-language set authoritative.** Update presets only for languages already supported by the hosted agent; do not silently add or remove provider languages. A mismatch or rejected provider update must be surfaced rather than reported as success.

## Risks / Trade-offs

- [The provider rejects a configured voice or greeting preset] → Keep local settings, return a clear hosted-sync failure, and support retry through the existing hosted synchronization action.
- [A dashboard edit races with an application update] → Read the latest hosted configuration, merge only application-managed preset fields, and serialize application syncs with the existing hosted admin lock.
- [A language is configured in the app but not supported by the hosted agent] → Do not claim that its voice is active; return a clear sync failure and leave the provider's supported-language set unchanged.
- [A call is already connected during a settings change] → Apply the change to subsequent sessions only and leave the active provider conversation untouched.

## Migration Plan

Add a reversible database migration for the optional greeting column, defaulting existing rows to empty. Deploy the migration before the server version that reads or writes greetings. The previous hosted first message remains in effect until an administrator configures an English greeting or a language-specific greeting; rollback drops the column and restores dashboard-managed hosted voice and greeting behavior.
