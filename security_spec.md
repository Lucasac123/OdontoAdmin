# Security Specification for OdontoAdmin

## 1. Data Invariants
- All clinical and financial records must belong to a valid dentist (owner).
- A record cannot be read or modified by anyone other than the authenticated dentist who owns it.
- Patient records must have a valid `dentistId` matching the creator's UID.
- Financial records must have a valid `dentistId`.
- Sensitive health data (odontogram, anamnesis, clinical evolutions) are private to the dentist and patient context.

## 2. The "Dirty Dozen" Payloads
These payloads should be REJECTED by the rules:
1. **Unauthorized Creation**: Attempt to create a patient doc with a `dentistId` that is NOT the sender's UID.
2. **Unauthorized Read**: Attempt to read another dentist's patient document.
3. **Unauthorized Update**: Attempt to change the `dentistId` of a patient document to hijack it.
4. **Invalid Collection Access**: Attempt to write to a collection not defined in the blueprint (e.g., `super_secret_admins`).
5. **PII Leak**: Attempt to list all patients without filtering by `dentistId`.
6. **Shadow Field Injection**: Attempt to create a patient with an unlisted field `isAdmin: true`.
7. **Type Poisoning**: Attempt to set `amount` in a finance document to a string instead of a number.
8. **Size Attack**: Attempt to set a patient name to a 1MB string.
9. **Status Shortcut**: (Reserved if applicable).
10. **Orphaned Record**: Attempt to create a clinical evolution for a patient ID that doesn't exist.
11. **Immutability Breach**: Attempt to change the `createdAt` timestamp after creation.
12. **Future Timestamp**: Attempt to set `createdAt` to a date in the future (not `request.time`).

## 3. Test Runner (Conceptual)
The `firestore.rules.test.ts` would verify that the above 12 scenarios return `PERMISSION_DENIED` while authorized requests succeed.
