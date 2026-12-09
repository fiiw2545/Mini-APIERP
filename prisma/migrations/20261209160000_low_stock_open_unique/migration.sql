-- สินค้าหนึ่งตัวมี alert สต็อกต่ำที่ "ยังเปิดอยู่" ได้ครั้งละหนึ่งรายการ (กันซ้ำเมื่อขายพร้อมกัน)
CREATE UNIQUE INDEX "LowStockAlert_open_product_key"
  ON "LowStockAlert" ("productId")
  WHERE "acknowledgedAt" IS NULL;
