# Private file-product pilot rehearsal

Use the exact owner-provided nine-product pilot kit (not public inventory or new
prices), extracted into a private local directory. Node 24:

    npm run rehearse:private-pilot -- /path/to/private-pilot-folder

The runner verifies manifest scope, CSV digests, exact nine SKUs, approved
draft metadata, commission arithmetic and each ZIP's filename, byte size and
SHA-256. The acceptance runner independently pins the nine approved draft
minor-unit values and 15/5/80 split. Recomputed self-described kit hashes cannot
change those terms. The kit's own approval labels are not new authorization and
must not be treated as a signature. No private file bytes or real owner identifiers are
in this repository.

It invokes the actual Store Worker entry point with all local D1 migrations
applied to an in-memory SQLite database, a private object adapter and fictional
SSO/Pay adapters. The nine draft submissions, independent review, actual file
inspection, matching fixture Pay catalog observation and sandbox listing are
created only in this disposable database. All nine products go through
agent approval, stable quote and sandbox intent retries, pending-payment denial,
verified purchase, exact-currency receipt, byte-identical private download,
wrong-buyer and same-subject cross-tenant denial, and independent refund
reversal. The owner and agent reconciliation totals are verified after the nine payments
and after each individual reversal; paid unrelated files remain available.
The approved fixture amounts total ₦34,000 with ₦5,100 agent, ₦1,700 platform
and ₦27,200 merchant allocations, before processing fees. All amounts are
simulated and never paid out. The database and in-memory objects are discarded.

The runner is intentionally unable to reach real SSO, Central Pay, Cloudflare
or storage. It prints narrow per-product fixture results and aggregate totals only; no raw
private files, real secret, buyer or order identifiers, payment URL, or
credential. CI uses nine distinct synthetic empty ZIP archives, not commercial
content, and rejects recomputed-but-changed approved prices/splits and tampered
bytes. No live authority or content rights are inferred.
Any mismatch fails with nonzero exit. This proves isolated workflow behaviour,
not actual hosted sandbox access, real provider verification or approval for
publication or payment. Named app-service SKUs remain blocked until each exact
service's signed provisioning and revocation contract is verified.
