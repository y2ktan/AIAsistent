# Design

## Context

See `proposal.md` for motivation and `specs/voice-language-support/spec.md` for the add-only, review-before-save contract. The admin page loads local voice-language rows and a language catalog separately. The server already stores the ElevenLabs credential encrypted and reads the configured hosted agent through its server-side client.

## Goals / Non-Goals

**Goals:**
- Keep the ElevenLabs credential and provider request on the server.
- Make the sync a read-only import of language codes and assigned voice IDs into the browser's editable local draft.
- Reuse the language catalog and existing save path so imported rows follow current validation and audit behavior.

**Non-Goals:**
- Import hosted greetings, default language, model, prompts, or other agent settings.
- Change hosted presets or automatically save imported local rows.
- Add catalog entries for language codes the application does not recognize.

## Decisions

1. **Expose hosted preset codes and assigned voice IDs through an admin-only read endpoint.** Add a route under the voice-language admin API that uses the stored agent ID and decrypted server-side key to read the hosted agent, then returns only preset codes and each preset's `overrides.tts.voice_id` when present. Do not return or log the full agent response or credential. Reuse the existing hosted client and agent-read validation rather than adding another provider transport.

   Alternative considered: Fetch ElevenLabs directly from the browser. Rejected because it would expose the provider credential and couple the UI to provider authorization and response details.

2. **Merge presets into the current client draft.** On button click, map returned codes through the existing catalog and append only codes not already in the draft. Initialize each added row with its catalog name, the hosted ElevenLabs voice ID when present, and an empty greeting. Never replace existing rows or remove local-only languages. Preserve the current default language and any unsaved field edits.

   Alternative considered: replace the local language list with the hosted preset map. Rejected because the app's local supported-language list has independent ownership and may contain intentional local-only languages or voice assignments.

3. **Keep persistence on the existing save action.** The import action only changes the editable form state. The administrator reviews the new rows and uses Save Voice Languages to persist; this keeps existing validation, hosted synchronization, and audit behavior centralized.

4. **Report partial catalog matches explicitly.** Return the preset codes from the server and let the client classify recognized and unrecognized codes using the catalog. Add recognized missing codes, and show a notice for skipped unknown codes or when nothing new was added. On provider or authorization failure, leave the draft unchanged and show a sanitized error.

## Risks / Trade-offs

- [The hosted agent has preset codes outside the application's catalog] → Skip those codes and disclose them; do not invent display names or silently modify the catalog.
- [A provider read fails after local edits are in progress] → Do not update the draft on failure, preserving the administrator's unsaved values.
- [A strict hosted-agent validation rejects an agent for an unrelated configuration issue] → Reuse the current validated read path for consistent private-agent safeguards; surface the sanitized reason and retain the existing manual Add Language flow.

## Migration Plan

No database migration is needed. Deploy the server endpoint and UI together. Rollback removes the import action and endpoint; locally saved language settings remain unchanged.
