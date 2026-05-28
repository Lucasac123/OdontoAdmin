# Firestore Security Specification

## Data Invariants
1. **User Identity Isolation**: A user can only access their own profile in the `users` collection. The document ID in the `users` collection MUST match the `request.auth.uid`.
2. **Resource Ownership**: All clinical data (patients, appointments, finances, etc.) must be associated with a `dentistId`. A user can only access records where `dentistId` matches their `request.auth.uid`.
3. **Immutable Fields**: Fields such as `createdAt` and `dentistId` must be immutable after creation to prevent data orphaned or ownership spoofing.
4. **ID Poisoning Prevention**: All document path variables must be validated for size and character set (alphanumeric, underscore, hyphen).

## The "Dirty Dozen" Payloads (Deny List)
The following operations MUST be rejected by the security rules:

1. **Identity Spoofing (Create)**:
   - Collection: `patients`
   - Payload: `{ "id": "p1", "dentistId": "evil_uid", "name": "Victim", "createdAt": "2023-01-01" }`
   - Reason: `dentistId` does not match `request.auth.uid`.

2. **Cross-User Leak (Read)**:
   - Path: `/users/victim_uid`
   - Operation: `get`
   - Reason: Authenticated user `attacker_uid` cannot read `victim_uid`'s profile.

3. **Ownership Hijack (Update)**:
   - Path: `/patients/p1`
   - Payload: `{ "dentistId": "attacker_uid" }` (on a document owned by `victim_uid`)
   - Reason: Cannot update ownership of a document.

4. **Shadow Field Injection**:
   - Collection: `users`
   - Payload: `{ "name": "John", "isAdmin": true }`
   - Reason: `isAdmin` field is not allowed in the user schema (System-Generated/Private).

5. **Resource Poisoning (Long ID)**:
   - Path: `/patients/very-long-id-exceeding-128-characters...`
   - Operation: `create`
   - Reason: Document ID exceeds size limit.

6. **Blanket Query Scraping**:
   - Operation: `list` on `/patients` without `where("dentistId", "==", auth.uid)`
   - Reason: Rules must enforce list constraints.

7. **PII Leak (Unauthorized List)**:
   - Operation: `list` on `/users`
   - Reason: Users collection should generally not support listing profiles of other users.

8. **State Shortcutting (Terminal State)**:
   - Path: `/lab_jobs/j1`
   - Current State: `status: "Recebido"`
   - Payload: `{ "status": "Planejado" }`
   - Reason: (If applicable) Moving backwards from a terminal or advanced state should be prevented or restricted.

9. **Orphaned Record (Missing Parent)**:
   - Collection: `clinical_evolutions`
   - Payload: `{ "patientId": "non_existent_patient", ... }`
   - Reason: Verify existence of referenced patient.

10. **Timestamp Spoofing**:
    - Payload: `{ "createdAt": "2000-01-01" }` (Client-provided ancient date)
    - Reason: Must use `request.time` for server-side timestamp validation.

11. **Mass Update Attack**:
    - Operation: `update` affecting multiple non-whitelisted keys.
    - Reason: `affectedKeys().hasOnly()` check failure.

12. **Unauthorized Metadata Modification**:
    - Path: `/files/f1`
    - Payload: `{ "url": "malicious-site.com" }`
    - Reason: Update not allowed by non-owner.
