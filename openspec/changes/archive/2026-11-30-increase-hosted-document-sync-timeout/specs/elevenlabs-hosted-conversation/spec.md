# Spec Delta

## ADDED Requirements

### Requirement: Bounded hosted document synchronization requests
Hosted Knowledge Base document synchronization SHALL allow each ElevenLabs request to run for up to the operation's remaining deadline, without a shorter generic HTTP-client timeout, and SHALL remain bounded by the overall synchronization deadline.

#### Scenario: Larger document request completes within the synchronization deadline
- **WHEN** an ElevenLabs document synchronization request takes longer than the generic hosted-request timeout but completes within the synchronization deadline
- **THEN** the request is allowed to complete and the document continues through synchronization

#### Scenario: Document synchronization exceeds its deadline
- **WHEN** a document synchronization request does not complete before the overall synchronization deadline
- **THEN** the document is reported as failed, other documents retain their independent results, and the request is canceled without continuing indefinitely
