# Page Specifications 05 — Management, Settings, Backup and Support

## Businesses

The Businesses page manages legal/business identities and access context. Distinguish the signed-in user from the business entity whose records are managed.

Directory: display/legal name, registration/GST status, active/archived state, user access summary and active indicator.

Detail: identity/address, tax registration/effective defaults, invoice numbering/configuration where supported, bank relationships, users/roles and document branding/template preferences.

Switching active business is a shell action; editing a business profile is a management workflow. Archiving preserves historical records and backup recoverability. Access changes are enforced by API.

## Services & Items

This is a reusable catalog for invoice lines and is separate from Clients.

Fields where applicable: name/description, type/category, default rate, unit, SAC/HSN, tax treatment/default rate and active/archived state.

Support search and quick create/edit. Invoice creation may use catalog items or one-off lines without forcing catalog maintenance.

Changing item name, rate or tax default must never rewrite old invoice line items. Documents retain values captured at creation/issue.

## Settings & Security

Organize by user intent:

- Account/profile.
- Password, PIN/passkey and session controls.
- Users and access roles.
- Display preferences: theme and density.
- Application preferences.
- Audit/history access where permitted.
- About, legal and version details.

Do not create one endless settings form. Explain what changes and whether it applies to the user, device, business or all users.

Security-sensitive actions follow existing re-authentication/confirmation rules. Secret values must not appear in logs, analytics, screenshots or error payloads. Direct route/API access must not bypass role restrictions.

## Backup & Recovery overview

Backup is a core trust feature of a local-first product. The main page answers:

- Is automatic backup configured?
- When was the last successful backup?
- Where is it stored?
- Is it encrypted?
- Was integrity verification successful?
- Is recovery key/material available?

Show concise status first. Advanced configuration belongs below the fold or in a separate advanced section.

### Create backup

1. Show destination and encryption/recovery dependency.
2. Explain what is included.
3. Start backup.
4. Show progress only when progress is real and measurable.
5. Confirm success only after file write and verification.
6. On failure, show failed stage and recovery action.

### Restore

1. Select backup source.
2. Verify integrity and supported schema.
3. Verify encryption/decryption readiness.
4. Show workspace identity, record counts and backup timestamp.
5. Explain current workspace data will be replaced.
6. Require explicit confirmation.
7. Create pre-restore safety snapshot.
8. Perform restore/migration and verify.
9. Roll back if replacement fails.
10. Return to safe authenticated state.

Never delete source backup as part of restore. Never claim restore succeeded before verification.

## Help and About

Help is task-oriented: create invoice, record payment, understand GST/TDS figures, create/verify backup and restore workspace.

About contains version/build details, legal notices and product limitations. Tax/legal language must not imply statutory certification.

## Acceptance criteria

- Business identity and active selection are distinct.
- Catalog edits never mutate historical documents.
- Settings are grouped by scope and intent.
- Privileged actions are enforced server-side.
- Backup status is truthful and understandable.
- Restore includes pre-restore snapshot, verification and rollback.
- Help content explains actual product behavior, not aspirational features.
