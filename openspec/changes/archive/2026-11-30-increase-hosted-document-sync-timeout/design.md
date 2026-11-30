# Design

## Context

See `proposal.md` for motivation and `specs/elevenlabs-hosted-conversation/spec.md` for the bounded request behavior. Hosted document sync already has a 60-second operation context, while the shared ElevenLabs HTTP client has a 10-second client timeout and is also used by voice-session and agent-configuration requests.

## Goals / Non-Goals

**Goals:**
- Let Knowledge Base requests use the time remaining in the document-sync operation instead of being cut off by the shorter shared-client timeout.
- Preserve a hard operation deadline and the existing per-document failure and retry semantics.
- Keep other hosted-agent operations on the existing HTTP client and timeout.

**Non-Goals:**
- Add an administrator-configurable timeout.
- Change document extraction, RAG indexing behavior, or ElevenLabs request payloads.
- Retry provider requests automatically or change their error disclosure policy.

## Decisions

1. **Use a dedicated HTTP client for hosted document synchronization.** Create the client with a timeout that matches the existing 60-second operation deadline and use it in full and per-document Knowledge Base sync paths. The request context remains authoritative, so each request is bounded by the lesser of the client timeout and the operation's remaining time. Keep `newHostedClient` unchanged for token issuance, agent configuration, and other hosted calls.

   Alternative considered: Increase the timeout on the shared hosted client. Rejected because it would also change latency and resource bounds for unrelated hosted operations.

2. **Retain the overall synchronization deadline and partial failure handling.** Do not remove context cancellation. If a request cannot finish within the remaining operation budget, keep marking that document failed, preserve the successful state of other documents, and allow the existing targeted retry flow.

   Alternative considered: Retry timed-out requests automatically. Rejected because request completion may be ambiguous and retrying create operations could produce duplicate hosted documents.

3. **Test the document client timeout independently from the shared client.** Add a focused test showing a delayed document-sync HTTP request can complete within the dedicated client budget while ordinary hosted requests retain their shorter timeout. Use a short injected test budget so the test does not wait tens of seconds.

## Risks / Trade-offs

- [A longer request can occupy a server handler and connection longer] → Retain the operation deadline and keep the longer timeout limited to hosted document synchronization.
- [A provider may complete a request after the caller's deadline] → Keep existing sync-state persistence and targeted retry behavior; do not introduce automatic retries.

## Migration Plan

No data migration is required. Deploy the server change; rollback restores the shared 10-second client for hosted document sync. Existing failed documents can be retried through the current admin flow.
