export const sampleSql = `
CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL);
CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, price_cents INTEGER NOT NULL);
CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), ordered_on TEXT NOT NULL);
CREATE TABLE order_items (order_id INTEGER REFERENCES orders(id), product_id INTEGER REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK(quantity > 0), PRIMARY KEY (order_id, product_id));
INSERT INTO customers VALUES (1,'Mira Sen','Pune'),(2,'Theo Park','Seoul'),(3,'Lena Ortiz','Lima'),
  (4,'Sam Okafor','Lagos'),(5,'Ari Chen','Taipei'),(6,'Jo Vega','Quito');
INSERT INTO products VALUES (1,'Field notebook','Stationery',850),(2,'Gel pen set','Stationery',1200),
  (3,'Ceramic mug','Home',1800),(4,'Canvas tote','Accessories',2200),(5,'Desk lamp','Home',4200),
  (6,'Travel pouch','Accessories',1550);
INSERT INTO orders VALUES (101,1,'2026-01-05'),(102,2,'2026-01-07'),(103,3,'2026-01-09'),(104,1,'2026-02-12'),
  (105,4,'2026-02-14'),(106,5,'2026-02-16'),(107,2,'2026-03-03'),(108,3,'2026-03-04');
INSERT INTO order_items VALUES (101,1,2),(101,3,1),(102,4,1),(102,6,2),(103,2,3),(104,5,1),
  (104,1,4),(105,3,2),(105,4,2),(106,6,1),(107,5,2),(107,2,1),(108,1,1),(108,3,1);`

export const sqlExamples = [
  { name: 'Sales by customer', sql: `SELECT c.name, COUNT(DISTINCT o.id) AS orders,
       SUM(i.quantity * p.price_cents) / 100.0 AS total
FROM customers AS c
JOIN orders AS o ON o.customer_id = c.id
JOIN order_items AS i ON i.order_id = o.id
JOIN products AS p ON p.id = i.product_id
GROUP BY c.id, c.name
HAVING SUM(i.quantity * p.price_cents) >= 4000
ORDER BY total DESC;` },
  { name: 'Filter and order products', sql: `SELECT name, category, price_cents / 100.0 AS price
FROM products
WHERE price_cents < 2000
ORDER BY price DESC;` },
  { name: 'Customers with no orders', sql: `SELECT name, city
FROM customers AS c
WHERE NOT EXISTS (
  SELECT 1 FROM orders AS o WHERE o.customer_id = c.id
)
ORDER BY name;` },
] as const
