# Private master-inventory acceptance

The public Store launch collection contains nine completed but unpublished
pack previews. The owner's separate master inventory currently covers
60 unpublished SKUs: 51 private ZIP file candidates (of which nine have
draft-only approved prices), and nine app-service candidates. No private
archive, price schedule, Library identifier, customer data, or release
authorization is embedded in this repository.

After receiving the owner-approved private evidence, arrange the **existing**
master CSV, all 51 ZIPs in a single private local directory (exact registered
filenames), and the extracted nine-product pilot kit in another private
directory. Do not publish them as Pages assets or commit them to GitHub.

On Node 24:

```bash
node scripts/audit-private-inventory.mjs \
  /private/master.csv /private/all-zips /private/pilot-kit \
  "$INDEPENDENT_INVENTORY_SHA256" "$INDEPENDENT_PILOT_MANIFEST_SHA256"
```

The two expected digests must come from independently recorded, owner-reviewed
evidence, not a just-recomputed digest of a potentially substituted file.
The tool verifies the digest of the master and pilot manifest, the 60-row
shape, unique SKUs and archive names, explicit unpublished/access states,
exact current nine preview and nine service SKU sets, category/deliverable/
source/required-evidence metadata, all nine approved draft price and identity
matches against the private pilot kit, the existing 15/5/80 sandbox split,
and actual byte count, registered SHA-256 and ZIP signature of all 51 files.
It also rejects generic checkout of the nine named app-service candidates,
prices on any of the 42 other file candidates, and unexpected publication
states. Output contains aggregate counts only.

This is a private, read-only CLI. No network calls, hosted asset uploads,
entitlements, orders, migrations, or product publications are performed.
An integrity match does not independently prove legal ownership, licensing,
technical/educational accuracy, actual merchant approval, hosted delivery
or a real Central Pay payment. Each must be validated through its existing
authoritative process. A source manifest is not an authorization or a digital
signature. The remaining 42 private packages need approved pricing and
relevant expert content/rights review; the nine app-service candidates need
the exact target-app entitlement contract. Keep everything unpublished until
the existing release gates have genuinely passed.

The new synthetic automated test validates the complete manifest and actual
temporary fixture archives, including tampering and disallowed prices,
entitlements and publication states. Fixtures are not commercial inventory.
