CREATE TABLE store_sandbox_checkout_sessions (
    tenant_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    buyer_email TEXT NOT NULL,
    checkout_url TEXT,
    PRIMARY KEY (tenant_id, order_id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES central_pay_orders (tenant_id, order_id)
) STRICT;
