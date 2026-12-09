import { describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import {
  GET as listPOs,
  POST as createPO,
} from "@/app/api/purchase-orders/route";
import { PATCH as patchPO } from "@/app/api/purchase-orders/[id]/route";
import { POST as confirmPO } from "@/app/api/purchase-orders/[id]/confirm/route";
import { POST as cancelPO } from "@/app/api/purchase-orders/[id]/cancel/route";
import { POST as receivePO } from "@/app/api/purchase-orders/[id]/receipts/route";
import {
  ALL_SCOPES,
  apiRequest,
  createProduct,
  createSupplier,
  createTenantWithKey,
  noParams,
  withId,
} from "./helpers";

async function setup(stock = 0) {
  const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
  const supplier = await createSupplier(tenant.id);
  const product = await createProduct(tenant.id, { stock });
  return { tenant, key: rawKey, supplier, product };
}

async function newPO(
  key: string,
  supplierId: string,
  items: Array<{ productId: string; quantity: number; unitCost: string }>,
) {
  const res = await createPO(
    apiRequest("/api/purchase-orders", {
      key,
      method: "POST",
      body: { supplierId, items },
    }),
    noParams,
  );
  return { res, body: await res.json() };
}

const post = (
  handler: typeof confirmPO,
  path: string,
  key: string,
  id: string,
  body?: unknown,
) => handler(apiRequest(path, { key, method: "POST", body }), withId(id));

describe("purchase orders", () => {
  it("creates a DRAFT with computed total and a PO-YYYYMM-0001 number", async () => {
    const { key, supplier, product } = await setup();
    const { res, body } = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 3, unitCost: "2.50" },
    ]);

    expect(res.status).toBe(201);
    expect(body.data.status).toBe("DRAFT");
    expect(body.data.total).toBe("7.5");
    expect(body.data.orderNumber).toMatch(/^PO-\d{6}-0001$/);
  });

  it("issues unique sequential numbers under concurrent creation", async () => {
    const { key, supplier, product } = await setup();

    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        newPO(key, supplier.id, [
          { productId: product.id, quantity: 1, unitCost: "1.00" },
        ]),
      ),
    );

    expect(results.every((r) => r.res.status === 201)).toBe(true);
    const numbers = results.map((r) => r.body.data.orderNumber as string);
    expect(new Set(numbers).size).toBe(6);
    expect(numbers.map((n) => Number(n.slice(-4))).sort()).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });

  it("rejects invalid items and inactive supplier", async () => {
    const { tenant, key, supplier, product } = await setup();

    const dup = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 1, unitCost: "1.00" },
      { productId: product.id, quantity: 1, unitCost: "1.00" },
    ]);
    expect(dup.res.status).toBe(400);

    const badCost = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 1, unitCost: "1.234" },
    ]);
    expect(badCost.res.status).toBe(400);

    await prisma.supplier.update({
      where: { id: supplier.id },
      data: { isActive: false },
    });
    const inactive = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 1, unitCost: "1.00" },
    ]);
    expect(inactive.res.status).toBe(409);
    expect(tenant.id).toBeTruthy();
  });

  it("edits only DRAFT orders", async () => {
    const { key, supplier, product } = await setup();
    const { body } = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 2, unitCost: "5.00" },
    ]);
    const id = body.data.id as string;

    const edit = await patchPO(
      apiRequest(`/api/purchase-orders/${id}`, {
        key,
        method: "PATCH",
        body: {
          items: [{ productId: product.id, quantity: 4, unitCost: "5.00" }],
        },
      }),
      withId(id),
    );
    expect(edit.status).toBe(200);
    expect((await edit.json()).data.total).toBe("20");

    await post(confirmPO, `/api/purchase-orders/${id}/confirm`, key, id);

    const editAfter = await patchPO(
      apiRequest(`/api/purchase-orders/${id}`, {
        key,
        method: "PATCH",
        body: { note: "late" },
      }),
      withId(id),
    );
    expect(editAfter.status).toBe(409);
  });

  it("confirms once, then partially and fully receives into stock", async () => {
    const { key, supplier, product } = await setup(0);
    const { body } = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 10, unitCost: "3.00" },
    ]);
    const id = body.data.id as string;
    const itemId = body.data.items[0].id as string;

    // รับของก่อน confirm ไม่ได้
    const early = await post(
      receivePO,
      `/api/purchase-orders/${id}/receipts`,
      key,
      id,
      { items: [{ purchaseOrderItemId: itemId, quantity: 1 }] },
    );
    expect(early.status).toBe(409);

    expect(
      (await post(confirmPO, `/api/purchase-orders/${id}/confirm`, key, id))
        .status,
    ).toBe(200);
    expect(
      (await post(confirmPO, `/api/purchase-orders/${id}/confirm`, key, id))
        .status,
    ).toBe(409);

    const first = await post(
      receivePO,
      `/api/purchase-orders/${id}/receipts`,
      key,
      id,
      { items: [{ purchaseOrderItemId: itemId, quantity: 4 }] },
    );
    expect(first.status).toBe(201);
    expect((await first.json()).data.purchaseOrder.status).toBe(
      "PARTIALLY_RECEIVED",
    );

    // รับเกินจำนวนที่สั่ง
    const over = await post(
      receivePO,
      `/api/purchase-orders/${id}/receipts`,
      key,
      id,
      { items: [{ purchaseOrderItemId: itemId, quantity: 7 }] },
    );
    expect(over.status).toBe(409);

    // รับบางส่วนแล้วยกเลิกไม่ได้
    expect(
      (await post(cancelPO, `/api/purchase-orders/${id}/cancel`, key, id))
        .status,
    ).toBe(409);

    const last = await post(
      receivePO,
      `/api/purchase-orders/${id}/receipts`,
      key,
      id,
      { items: [{ purchaseOrderItemId: itemId, quantity: 6 }] },
    );
    expect((await last.json()).data.purchaseOrder.status).toBe("RECEIVED");

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(10);
    expect(
      await prisma.stockMovement.count({
        where: { purchaseOrderId: id, type: "RECEIPT" },
      }),
    ).toBe(2);
  });

  it("never over-receives under concurrent receipts", async () => {
    const { key, supplier, product } = await setup(0);
    const { body } = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 5, unitCost: "1.00" },
    ]);
    const id = body.data.id as string;
    const itemId = body.data.items[0].id as string;
    await post(confirmPO, `/api/purchase-orders/${id}/confirm`, key, id);

    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        post(receivePO, `/api/purchase-orders/${id}/receipts`, key, id, {
          items: [{ purchaseOrderItemId: itemId, quantity: 1 }],
        }),
      ),
    );

    expect(responses.filter((r) => r.status === 201).length).toBe(5);
    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(5);
  });

  it("cancels an ORDERED order that has no receipts", async () => {
    const { key, supplier, product } = await setup();
    const { body } = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 1, unitCost: "1.00" },
    ]);
    const id = body.data.id as string;
    await post(confirmPO, `/api/purchase-orders/${id}/confirm`, key, id);

    const res = await post(cancelPO, `/api/purchase-orders/${id}/cancel`, key, id);
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe("CANCELLED");
  });

  it("filters the list by status", async () => {
    const { key, supplier, product } = await setup();
    const { body } = await newPO(key, supplier.id, [
      { productId: product.id, quantity: 1, unitCost: "1.00" },
    ]);
    await post(
      confirmPO,
      `/api/purchase-orders/${body.data.id}/confirm`,
      key,
      body.data.id,
    );
    await newPO(key, supplier.id, [
      { productId: product.id, quantity: 1, unitCost: "1.00" },
    ]);

    const res = await listPOs(
      apiRequest("/api/purchase-orders?status=ORDERED", { key }),
      noParams,
    );
    const json = await res.json();
    expect(json.pagination.total).toBe(1);
    expect(json.data[0].status).toBe("ORDERED");
  });
});
