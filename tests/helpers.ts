import { randomBytes } from "node:crypto";
import prisma from "@/lib/prisma";
import { hashApiKey } from "@/lib/auth/api-key";

/** สร้าง tenant + API key ใหม่ที่ไม่ซ้ำกันในแต่ละเทสต์ (ไม่ต้องล้างฐานข้อมูล) */
export async function createTenantWithKey(scopes: string[]) {
  const suffix = randomBytes(6).toString("hex");
  const tenant = await prisma.tenant.create({
    data: { name: `Test ${suffix}`, code: `T${suffix}`.toUpperCase() },
  });
  const rawKey = `erp_test_${randomBytes(16).toString("hex")}`;

  await prisma.apiKey.create({
    data: {
      tenantId: tenant.id,
      name: `key-${suffix}`,
      keyPrefix: rawKey.slice(0, 16),
      keyHash: hashApiKey(rawKey),
      scopes,
    },
  });

  return { tenant, rawKey };
}

export function createProduct(
  tenantId: string,
  overrides: { sku?: string; price?: string; stock?: number } = {},
) {
  return prisma.product.create({
    data: {
      tenantId,
      sku: overrides.sku ?? `SKU-${randomBytes(4).toString("hex")}`,
      name: "Test product",
      price: overrides.price ?? "10.00",
      stock: overrides.stock ?? 0,
    },
  });
}

export function createSupplier(tenantId: string) {
  const code = `SUP-${randomBytes(4).toString("hex")}`;

  return prisma.supplier.create({
    data: { tenantId, supplierCode: code, name: `Supplier ${code}` },
  });
}

/** scope ครบทุกตัวที่ API ใช้ ไว้ทดสอบว่าการข้าม tenant ถูกบล็อกแม้มีสิทธิ์เต็ม */
export const ALL_SCOPES = [
  "products:read",
  "products:write",
  "suppliers:read",
  "suppliers:write",
  "purchase-orders:read",
  "purchase-orders:write",
  "purchase-orders:confirm",
  "purchase-orders:cancel",
  "receipts:write",
  "sales:read",
  "sales:write",
  "sales:cancel",
  "stock:read",
  "stock:adjust",
  "reports:read",
  "audit:read",
];

/** สร้าง Request สำหรับเรียก route handler ตรงๆ */
export function apiRequest(
  path: string,
  options: { key?: string; method?: string; body?: unknown } = {},
) {
  return new Request(`http://localhost${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.key ? { authorization: `Bearer ${options.key}` } : {}),
      ...(options.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

export const noParams = { params: Promise.resolve({}) } as never;

export function withId(id: string) {
  return { params: Promise.resolve({ id }) } as never;
}
