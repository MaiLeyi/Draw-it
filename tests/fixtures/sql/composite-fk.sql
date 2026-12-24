CREATE TABLE parent (
  tenant_id INT NOT NULL,
  code INT NOT NULL,
  name VARCHAR(64) NOT NULL,
  PRIMARY KEY (tenant_id, code)
);
CREATE TABLE child (
  id BIGINT PRIMARY KEY,
  tenant_id INT NOT NULL,
  parent_code INT NOT NULL,
  CONSTRAINT fk_child_parent FOREIGN KEY (tenant_id, parent_code) REFERENCES parent (tenant_id, code) ON DELETE CASCADE ON UPDATE NO ACTION
);
ALTER TABLE child ADD CONSTRAINT fk_child_self FOREIGN KEY (id) REFERENCES child (id);
