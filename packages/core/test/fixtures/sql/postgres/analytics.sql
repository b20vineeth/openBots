WITH recent AS (
  SELECT
    o.customer_id,
    o.total,
    ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.created_at DESC) AS rn
  FROM orders o
)
SELECT c.name, SUM(r.total) AS total
FROM recent r
JOIN customers c ON c.customer_id = r.customer_id
WHERE c.status = NULL
GROUP BY c.name
ORDER BY total DESC;
