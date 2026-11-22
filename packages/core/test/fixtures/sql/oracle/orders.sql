CREATE TABLE customers (
  customer_id NUMBER PRIMARY KEY,
  name VARCHAR2(100) NOT NULL,
  status VARCHAR2(20) DEFAULT 'ACTIVE',
  created_at DATE
);

CREATE TABLE orders (
  order_id NUMBER PRIMARY KEY,
  customer_id NUMBER NOT NULL,
  status VARCHAR2(20),
  total NUMBER(12,2),
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers (customer_id)
);

CREATE SEQUENCE orders_seq START WITH 1;

CREATE INDEX idx_orders_customer ON orders (customer_id);

CREATE OR REPLACE PROCEDURE close_orders(p_customer IN NUMBER) AS
BEGIN
  UPDATE orders SET status = 'CLOSED' WHERE customer_id = p_customer AND status = 'OPEN';
END;

SELECT o.order_id, c.name, NVL(o.total, 0) AS total
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
WHERE o.status = 'OPEN';
