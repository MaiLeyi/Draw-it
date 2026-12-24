CREATE TABLE a (
  id INT PRIMARY KEY,
  b_id INT,
  CONSTRAINT fk_a_b FOREIGN KEY (b_id) REFERENCES b (id)
);
CREATE TABLE b (
  id INT PRIMARY KEY,
  a_id INT,
  CONSTRAINT fk_b_a FOREIGN KEY (a_id) REFERENCES a (id)
);
CREATE TABLE self_ref (
  id INT PRIMARY KEY,
  parent_id INT,
  CONSTRAINT fk_self FOREIGN KEY (parent_id) REFERENCES self_ref (id)
);
