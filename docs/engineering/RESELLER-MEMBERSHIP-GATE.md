# Reseller active membership gate

The existing Store Worker now rechecks the reseller's active, exact-tenant
Central SSO-backed membership in the SQL used to enroll, approve, read and
edit a storefront. A previously approved storefront is not enough to appear
in the anonymous public catalogue: the preflight and product query require
that same active membership, with a final availability check before return.

A reviewer may still reject a pending or suspend an already approved,
deactivated agent. Administrative review history is not deleted and no
order, payment, allocation or product is changed. Reactivating the existing
membership does not unsuspend an independently suspended storefront.

This is a private review candidate; existing public catalogue, reseller,
checkout and private binding flags remain unchanged. There are no migrations,
new infrastructure, product publication, payments or live identity calls.
Regression tests use all existing local migrations and the actual Worker.
