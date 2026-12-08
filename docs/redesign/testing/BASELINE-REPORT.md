# v1.0.2 Baseline Report

**Status:** Phase 0 draft evidence  
**Recorded:** 2026-12-08  
**Baseline commit:** `466a87f67d258550583782e0fb905bb7df96a336`  
**Baseline branch:** `feature/redesign`

## Worktree state

The baseline worktree was **not clean**. An existing deletion is present at:

- `design-system/bharatledger/MASTER.md`

This deletion was not restored or otherwise modified during the audit. A clean,
reviewed baseline remains required before implementation begins.

## Validation results

All executable baseline checks passed:

| Check                   | Result | Notes                                      |
| ----------------------- | ------ | ------------------------------------------ |
| `pnpm run format:check` | Pass   | Existing files conform to Prettier         |
| `pnpm run typecheck`    | Pass   | Client and server TypeScript checks passed |
| `pnpm run lint`         | Pass   | No lint failures                           |
| `pnpm test`             | Pass   | 37 tests passed, 0 failed                  |
| `pnpm run test:ui`      | Pass   | 16 tests passed, 0 failed                  |
| `pnpm run build`        | Pass   | Server TypeScript and Vite build passed    |

The UI suite emits expected jsdom warnings because
`HTMLCanvasElement.getContext()` is not implemented. The warnings did not
produce test failures.

## Production build evidence

The baseline Vite build produced:

| Asset                     |      Size |      Gzip |
| ------------------------- | --------: | --------: |
| Main JavaScript           | 459.14 kB | 103.52 kB |
| Application CSS           |  50.30 kB |   9.56 kB |
| React vendor JavaScript   | 218.23 kB |  68.14 kB |
| Icon vendor JavaScript    | 205.86 kB |  48.52 kB |
| General vendor JavaScript |  38.34 kB |  12.11 kB |

The icon bundle is a useful investigation target for the redesign performance
phase, but no optimization is approved by this report.

## Test coverage relevant to redesign safety

The existing suites directly cover:

- Authentication and forced password changes
- Role and per-business access control
- Business isolation
- Invoice creation, issue, tax calculation and PDF generation
- Payment receipt rendering
- Hot SQLite backup
- Integrity verification
- Backup restore and migration
- Encrypted bank-account restore
- Missing encryption-key detection
- Old-schema migration
- Schema compatibility rejection
- GST/TDS boundary and money-engine cases

## Recovery evidence

The automated integration suite verifies:

1. A SQLite snapshot can be created while the database is active.
2. The snapshot passes integrity and schema checks.
3. Restoring the snapshot produces a migrated, readable database.
4. Encrypted values can be recovered when the correct key material is
   available.
5. Sessions are invalidated after restore.

## Populated recovery exercise

On 2026-12-08, a populated synthetic hot-backup fixture was copied into an
isolated recovery workspace and tested through the supported backup service.
The exercise created a new manual backup, verified it, mutated the live copy,
and restored the verified backup.

The fixture contained:

- 1 user
- 3 businesses
- 4 clients
- 25 services
- 2 invoices and 2 invoice items
- 1 payment
- 3 bank accounts
- 2 TDS transactions and 1 certificate

Verification results:

- Schema version: 14
- SQLite integrity: pass
- Backup compatibility: pass
- Encrypted bank readability: pass
- Sessions invalidated after restore: pass
- Entity counts before/after: exact match
- Gross/cash/remaining/TDS paise totals before/after: exact match
- Deliberate post-backup business-name mutation removed by restore: pass
- Restored settings endpoint returned the preserved backup directory: pass
- Restored invoice PDF generated successfully as a valid `%PDF-` document:
  pass

The first attempted recovery copy was rejected as evidence because it copied
only the main SQLite file and missed WAL-backed changes. The accepted exercise
uses the application's supported `VACUUM INTO` hot snapshot, as required for a
consistent backup.

## Phase 0 result and release blockers

- The exact baseline commit is recorded as an immutable snapshot.
- Baseline release tag and downloadable asset identifiers are not attached to
  the commit and remain a release-preparation blocker.
- Remote branch protection was not testable from this local checkout.
- The pre-existing deleted design-system file remains a clean-worktree blocker.
- All primary screens, important dialogs and supported desktop widths have been
  captured.
- The synthetic populated restore exercise passed.
- The approved visual direction is light-only pastel.
- The database recommendation is retain and extend additively only.

## Baseline conclusion

The current executable baseline is healthy. Phase 0 technical discovery is
complete, with release-hygiene blockers recorded separately. Existing domain
tests should be retained and extended rather than replaced.
