import { describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { GET as listSuppliers } from "@/app/api/suppliers/route";
import {
  GET as getSupplier,
  PATCH as patchSupplier,
} from "@/app/api/suppliers/[id]/route";
import {
  GET as listPOs,
  POST as createPO,
} from "@/app/api/purchase-orders/route";
import {
  GET as getPO,
  PATCH as patchPO,
} from "@/app/api/purchase-orders/[id]/route";
import { POST as confirmPO } from "@/app/api/purchase-orders/[id]/confirm/route";
import { POST as cancelPO } from "@/app/api/purchase-orders/[id]/cancel/route";
import { POST as receivePO } from "@/app/api/purchase-orders/[id]/receipts/route";
import { PATCH as patchProduct } from "@/app/api/products/[id]/route";
import { GET as listOrders } from "@/app/api/sales/orders/route";
import { POST as cancelSale } from "@/app/api/sales/orders/[id]/cancel/route";
import { POST as receiveStock } from "@/app/api/stock/receipts/route";
import { POST as adjustStock } from "@/app/api/stock/adjustments/route";
import { GET as movements } from "@/app/api/stock/movements/route";
import { GET as auditLogs } from "@/app/api/audit-logs/route";
import { GET as stockReport } from "@/app/api/reports/stock/route";
import {
  ALL_SCOPES,
  apiRequest,
  createProduct,
  createSupplier,
  createTenantWithKey,
  noParams,
  withId,
} from "./helpers";

/** tenant A มีข้อมูลครบ, tenant B มี scope เต็มแต่ต้องมองไม่เห็น/แตะต้องข้อมูลของ A ไม่ได้ */
async function twoTenants() {
  const a = await createTenantWithKey(ALL_SCOPES);
  const b = await createTenantWithKey(ALL_SCOPES);
  const supplier = await createSupplier(a.tenant.id);
  const product = await createProduct(a.tenant.id, { stock: 10 });

  const created = await createPO(
    apiRequest("/api/purchase-orders", {
      key: a.rawKey,
      method: "POST",
      body: {
        supplierId: supplier.id,
        items: [{ productId: product.id, quantity: 5, unitCost: "2.00" }],
      },
    }),
    noParams,
  );
  const po = (await created.json()).data;

  const sale = await prisma.salesOrder.create({
    data: {
      tenantId: a.tenant.id,
      orderNumber: "SO-ISO-0001",
      total: "10",
    },
  });

  return { a, b, supplier, product, po, sale };
}

describe("tenant isolation (tenant B has all scopes)", () => {
  it("hides suppliers", async () => {
    const { b, supplier } = await twoTenants();

    const list = await listSuppliers(
      apiRequest("/api/suppliers", { key: b.rawKey }),
      noParams,
    );
    expect(JSON.stringify(await list.json())).not.toContain(supplier.id);

    expect(
      (
        await getSupplier(
          apiRequest(`/api/suppliers/${supplier.id}`, { key: b.rawKey }),
          withId(supplier.id),
        )
      ).status,
    ).toBe(404);

    const patch = await patchSupplier(
      apiRequest(`/api/suppliers/${supplier.id}`, {
        key: b.rawKey,
        method: "PATCH",
        body: { name: "hacked" },
      }),
      withId(supplier.id),
    );
    expect(patch.status).toBe(404);
    const unchanged = await prisma.supplier.findUniqueOrThrow({
      where: { id: supplier.id },
    });
    expect(unchanged.name).not.toBe("hacked");
  });

  it("blocks every purchase-order operation", async () => {
    const { b, po, supplier, product } = await twoTenants();
    const id = po.id as string;
    const itemId = po.items[0].id as string;

    const list = await listPOs(
      apiRequest("/api/purchase-orders", { key: b.rawKey }),
      noParams,
    );
    expect(JSON.stringify(await list.json())).not.toContain(id);

    expect(
      (
        await getPO(
          apiRequest(`/api/purchase-orders/${id}`, { key: b.rawKey }),
          withId(id),
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await patchPO(
          apiRequest(`/api/purchase-orders/${id}`, {
            key: b.rawKey,
            method: "PATCH",
            body: { note: "x" },
          }),
          withId(id),
        )
      ).status,
    ).toBe(404);

    for (const [handler, path] of [
      [confirmPO, `/api/purchase-orders/${id}/confirm`],
      [cancelPO, `/api/purchase-orders/${id}/cancel`],
    ] as const) {
      const res = await handler(
        apiRequest(path, { key: b.rawKey, method: "POST" }),
        withId(id),
      );
      expect(res.status).toBe(404);
    }

    const receive = await receivePO(
      apiRequest(`/api/purchase-orders/${id}/receipts`, {
        key: b.rawKey,
        method: "POST",
        body: { items: [{ purchaseOrderItemId: itemId, quantity: 1 }] },
      }),
      withId(id),
    );
    expect(receive.status).toBe(404);

    // B สร้าง PO โดยอ้างผู้ขาย/สินค้าของ A ไม่ได้
    const cross = await createPO(
      apiRequest("/api/purchase-orders", {
        key: b.rawKey,
        method: "POST",
        body: {
          supplierId: supplier.id,
          items: [{ productId: product.id, quantity: 1, unitCost: "1.00" }],
        },
      }),
      noParams,
    );
    expect(cross.status).toBe(404);

    const state = await prisma.purchaseOrder.findUniqueOrThrow({
      where: { id },
    });
    expect(state.status).toBe("DRAFT");
  });

  it("blocks product, stock and sales access", async () => {
    const { b, product, sale } = await twoTenants();

    expect(
      (
        await patchProduct(
          apiRequest(`/api/products/${product.id}`, {
            key: b.rawKey,
            method: "PATCH",
            body: { name: "hacked" },
          }),
          withId(product.id),
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await receiveStock(
          apiRequest("/api/stock/receipts", {
            key: b.rawKey,
            method: "POST",
            body: { productId: product.id, quantity: 5 },
          }),
          noParams,
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await adjustStock(
          apiRequest("/api/stock/adjustments", {
            key: b.rawKey,
            method: "POST",
            body: { productId: product.id, delta: -1, note: "x" },
          }),
          noParams,
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await cancelSale(
          apiRequest(`/api/sales/orders/${sale.id}/cancel`, {
            key: b.rawKey,
            method: "POST",
          }),
          withId(sale.id),
        )
      ).status,
    ).toBe(404);

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(10);
    expect(after.name).not.toBe("hacked");
    expect(
      (await prisma.salesOrder.findUniqueOrThrow({ where: { id: sale.id } }))
        .status,
    ).toBe("COMPLETED");
  });

  it("hides sales orders, movements, audit logs and report data", async () => {
    const { a, b, product, sale } = await twoTenants();
    await prisma.stockMovement.create({
      data: {
        tenantId: a.tenant.id,
        productId: product.id,
        type: "RECEIPT",
        quantity: 1,
      },
    });

    const orders = await listOrders(
      apiRequest("/api/sales/orders", { key: b.rawKey }),
      noParams,
    );
    expect(JSON.stringify(await orders.json())).not.toContain(sale.id);

    const mv = await movements(
      apiRequest(`/api/stock/movements?productId=${product.id}`, {
        key: b.rawKey,
      }),
      noParams,
    );
    expect((await mv.json()).pagination.total).toBe(0);

    // audit log ของ A (สร้าง PO) ต้องไม่โผล่ให้ B แม้ filter ด้วย apiKeyId ของ A
    const aKey = await prisma.apiKey.findFirstOrThrow({
      where: { tenantId: a.tenant.id },
    });
    const logs = await auditLogs(
      apiRequest(`/api/audit-logs?apiKeyId=${aKey.id}`, { key: b.rawKey }),
      noParams,
    );
    expect((await logs.json()).pagination.total).toBe(0);

    const report = await stockReport(
      apiRequest("/api/reports/stock", { key: b.rawKey }),
      noParams,
    );
    const { data } = await report.json();
    expect(data.productCount).toBe(0);
    expect(data.totalUnits).toBe(0);
  });
});
