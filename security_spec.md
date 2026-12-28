# Security Specification — Nitol Motors Scrap Disposal Dashboard

## Data Invariants
1. Public viewers (no authentication) may ONLY `get` `/public_reports/latest` and `list`/`get` its `issue_chunks` and `item_chunks` matching the active `syncVersion`.
2. No PII (emails, phones, addresses, user profiles) is stored inside `/public_reports/*`.
3. Only a verified admin (`request.auth.token.email_verified == true` and email `mostofarenew@gmail.com` or doc in `/admins/{uid}`) can `create` or `update` `/public_reports/latest` or its chunk subcollections.
4. No client can write to `/admins/{uid}`.
5. `ownerId` and `createdAt` are immutable after creation; `updatedAt` must equal `request.time`.
6. All string fields enforce `.size()` limits; all arrays enforce max element limits; no shadow fields are allowed (`hasOnly`).

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated write to `/public_reports/latest`.
2. Signed-in non-admin user updating `/public_reports/latest`.
3. Spoofed admin email with `email_verified: false`.
4. Shadow field injection (`{ ..., extraAdmin: true }`) on `/public_reports/latest`.
5. Poisoned `ownerId` differing from `request.auth.uid`.
6. Changing immutable `createdAt` or `ownerId` on update.
7. Client-forged `updatedAt` not matching `request.time`.
8. Oversized `workshopName` (> 120 chars) or junk document ID (`$bad!`).
9. Oversized `rows` array (> 350 items in `issue_chunks` or > 400 in `item_chunks`).
10. Unbounded `list` query on `/public_reports` collection root.
11. Unscoped `list` query on `issue_chunks` without matching active `syncVersion`.
12. Client attempt to write to `/admins/{uid}` for self-privilege escalation.
