CREATE INDEX store_orders_by_buyer
ON central_pay_orders (tenant_id, buyer_subject, order_id)
WHERE buyer_subject IS NOT NULL;
