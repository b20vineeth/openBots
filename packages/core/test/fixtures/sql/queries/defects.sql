SELECT o.order_id, c.name
FROM orders o
JOIN customers c
WHERE o.status = 'OPEN';

SELECT id FROM users WHERE UPPER(email) = 'A@EXAMPLE.COM';

SELECT id FROM users WHERE email LIKE '%@example.com';

SELECT id FROM orders WHERE customer_id NOT IN (SELECT customer_id FROM customers);

SELECT DISTINCT o.order_id FROM orders o JOIN customers c ON c.customer_id = o.customer_id;
