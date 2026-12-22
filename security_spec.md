# ClassRescue Firestore Security Specification

## Data Invariants

1. **Default Deny**: Every unmatched path denies both reads and writes.
2. **Verified Identity**: All writes and workspace reads require `request.auth != null` and `request.auth.token.email_verified == true`.
3. **Owner & Collaborator Isolation**: Only `ownerUid` or a verified email present in `collaboratorEmails` (max 10 entries) may access a workspace or its `runs` / `history` subcollections.
4. **Master Gate Sync**: Every `runs/{runId}` and `history/{revisionId}` operation verifies membership against the parent `workspaces/{workspaceId}` document via `get()`.
5. **Immutable Identity & Timestamps**: `ownerUid`, `ownerEmail`, `workspaceId`, `createdByUid`, `committedByUid`, and `createdAt` cannot be modified after creation. Server time (`request.time`) is strictly enforced on `createdAt` and `updatedAt`.
6. **PII Isolation**: `/users/{userId}` restricts `get`/`create`/`update`/`delete` strictly to `request.auth.uid == userId` and denies `list`.
7. **Terminal Run Protection**: Once a disruption run reaches `approved` or `rejected`, schedule snapshots, changes, and status cannot be modified; only `studentNotice`, `noticeTone`, and `updatedAt` may be updated.
8. **Immutable Revision History**: `/workspaces/{workspaceId}/history/{revisionId}` allows `create` only and denies all `update` and `delete`.

## Adversarial Test Payloads ("Dirty Dozen")

1. **Shadow field on Workspace create**: Include `isAdmin: true` -> rejected by `hasOnly(...)`.
2. **Spoofed `ownerUid` on Workspace create**: Set `ownerUid` to another UID -> rejected by `incoming().ownerUid == request.auth.uid`.
3. **Unverified email access**: `request.auth.token.email_verified == false` with matching collaborator email -> rejected by `isEmailVerified()`.
4. **Oversized document ID**: `workspaceId` of 200 characters or invalid symbols -> rejected by `isValidId()`.
5. **Collaborator privilege escalation**: Collaborator updates `collaboratorEmails` or `ownerUid` -> rejected by collaborator `affectedKeys().hasOnly(...)`.
6. **Forged client timestamp**: Create a run with `createdAt` set to a fixed past timestamp -> rejected by `incoming().createdAt == request.time`.
7. **Oversized `message` string**: Submit a 2,000-character message -> rejected by `data.message.size() <= 800`.
8. **Unbounded array injection**: `collaboratorEmails` with 15 emails or `committedTimetable` with 60 entries -> rejected by `.size()` caps.
9. **Cross-user profile read**: User A calls `get /users/userB` -> rejected by `request.auth.uid == userId`.
10. **Blanket list scraping**: User not in `collaboratorEmails` calls `list /workspaces` -> rejected by `resource.data` ownership/email evaluation.
11. **Terminal run rewrite**: Mutate `proposedSnapshot` or `status` on an `approved` run -> rejected by terminal state guard.
12. **History tampering**: Call `update` or `delete` on `/workspaces/{wid}/history/{revId}` -> rejected by `allow update, delete: if false`.
