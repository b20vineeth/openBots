CREATE TABLE accounts (
  tenant_id NUMBER NOT NULL,
  account_id NUMBER NOT NULL,
  email VARCHAR2(200),
  PRIMARY KEY (tenant_id, account_id)
);

CREATE TABLE invoices (
  invoice_id NUMBER PRIMARY KEY,
  tenant_id NUMBER NOT NULL,
  account_id NUMBER NOT NULL,
  amount NUMBER(12,2) NOT NULL,
  CONSTRAINT fk_invoice_account FOREIGN KEY (tenant_id, account_id) REFERENCES accounts (tenant_id, account_id)
);

CREATE TABLE payments (
  payment_id NUMBER PRIMARY KEY,
  invoice_id NUMBER NOT NULL,
  amount NUMBER(12,2)
);

CREATE TABLE tags (
  tag_id NUMBER PRIMARY KEY,
  label VARCHAR2(60)
);

CREATE TABLE account_tags (
  tenant_id NUMBER NOT NULL,
  account_id NUMBER NOT NULL,
  tag_id NUMBER NOT NULL,
  CONSTRAINT fk_tag_account FOREIGN KEY (tenant_id, account_id) REFERENCES accounts (tenant_id, account_id),
  CONSTRAINT fk_tag_tag FOREIGN KEY (tag_id) REFERENCES tags (tag_id)
);

CREATE UNIQUE INDEX ux_accounts_email ON accounts (email);

CREATE VIEW active_accounts AS
SELECT account_id FROM accounts WHERE email IS NOT NULL;
