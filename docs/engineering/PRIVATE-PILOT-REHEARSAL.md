# Private file-product pilot rehearsal

Use the exact owner-provided nine-product pilot kit (not public inventory or new
prices), extracted into a private local directory. Node 24:

    npm run rehearse:private-pilot -- /path/to/private-pilot-folder

The runner verifies manifest scope, CSV digests, exact nine SKUs, approved
draft metadata, commission arithmetic and each ZIP's filename, byte size and
SHA-256. The kit's own approval labels are not new authorization and must not
be treated as a signature. No private file bytes or real owner identifiers are
in this repository.

It invokes the actual Store Worker entry point with all local D1 migrations
applied to an in-memory SQLite database, a private object adapter and fictional
SSO/Pay adapters. The nine draft submissions, independent review, actual file
inspection, matching fixture Pay catalog observation and sandbox listing are
created only in this disposable database. The first invoice goes through
agent approval, quote, idempotent fixture checkout, verified purchase, receipt,
byte-identical private download, buyer isolation, reconciled agent/platform/
merchant allocation and refund reversal. The database and files are discarded.

The runner is intentionally unable to reach real SSO, Central Pay, Cloudflare
or storage. It prints aggregate results only; no raw private files, real secret,
buyer details, payment URL or credential. A synthetic test runs it in CI.
Any mismatch fails with nonzero exit. This proves isolated workflow behaviour,
not actual hosted sandbox access, real provider verification or approval for
publication or payment. Named app-service SKUs remain blocked.
