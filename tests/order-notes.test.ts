import { describe, expect, it } from "vitest";
import { POST as createPO } from "@/app/api/purchase-orders/route";
import { PATCH as patchPO } from "@/app/api/purchase-orders/[id]/route";
import { POST as confirmPO } from "@/app/api/purchase-orders/[id]/confirm/route";
import { POST as cancelPO } from "@/app/api/purchase-orders/[id]/cancel/route";
import { POST as receivePO } from "@/app/api/purchase-orders/[id]/receipts/route";
import { POST as createSale } from "@/app/api/sales/orders/route";
import { POST as cancelSale } from "@/app/api/sales/orders/[id]/cancel/route";
import {
  ALL_SCOPES,
  apiRequest,
  createProduct,
  createSupplier,
  createTenantWithKey,
  noParams,
  withId,
} from "./helpers";

const lines = (note: string) => note.split("\n");

describe("order notes record what was done", () => {
  it("sales order: logs creation and cancellation, keeping the user's note", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await createProduct(tenant.id, { stock: 5 });

    const created = await createSale(
      apiRequest("/api/sales/orders", {
        key: rawKey,
        method: "POST",
        body: { note: "walk-in", items: [{ productId: product.id, quantity: 2 }] },
      }),
      noParams,
    );
    const order = (await created.json()).data;
    expect(lines(order.note)).toHaveLength(2);
    expect(order.note.startsWith("walk-in\n[")).toBe(true);
    expect(order.note).toContain("สร้างใบขาย 1 รายการ");

    const cancelled = await cancelSale(
      apiRequest(`/api/sales/orders/${order.id}/cancel`, {
        key: rawKey,
        method: "POST",
        body: { reason: "customer changed mind" },
      }),
      withId(order.id),
    );
    const after = (await cancelled.json()).data;
    expect(lines(after.note)).toHaveLength(3);
    expect(after.note).toContain("ยกเลิกใบขาย คืนสต็อก 1 รายการ");
    expect(after.note).toContain("customer changed mind");
  });

  it("purchase order: logs create, edit, confirm, receipts and cancel", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const supplier = await createSupplier(tenant.id);
    const product = await createProduct(tenant.id);
    const send = (handler: typeof confirmPO, path: string, id: string, body?: unknown) =>
      handler(apiRequest(path, { key: rawKey, method: "POST", body }), withId(id));

    const created = await createPO(
      apiRequest("/api/purchase-orders", {
        key: rawKey,
        method: "POST",
        body: {
          supplierId: supplier.id,
          items: [{ productId: product.id, quantity: 10, unitCost: "2" }],
        },
      }),
      noParams,
    );
    const po = (await created.json()).data;
    expect(po.note).toContain("สร้างใบสั่งซื้อ (DRAFT) 1 รายการ");

    const patched = await patchPO(
      apiRequest(`/api/purchase-orders/${po.id}`, {
        key: rawKey,
        method: "PATCH",
        body: { note: "rush" },
      }),
      withId(po.id),
    );
    const edited = (await patched.json()).data;
    expect(edited.note).toContain("หมายเหตุ: rush");
    expect(edited.note).toContain("สร้างใบสั่งซื้อ"); // ประวัติเดิมไม่หาย

    const confirmed = (
      await (await send(confirmPO, `/api/purchase-orders/${po.id}/confirm`, po.id)).json()
    ).data;
    expect(confirmed.note).toContain("ยืนยันใบสั่งซื้อ");

    const received = (
      await (
        await send(receivePO, `/api/purchase-orders/${po.id}/receipts`, po.id, {
          items: [{ purchaseOrderItemId: po.items[0].id, quantity: 4 }],
        })
      ).json()
    ).data.purchaseOrder;
    expect(received.note).toContain("รับของ 1 รายการ รวม 4 ชิ้น");
    expect(received.note).toContain("PARTIALLY_RECEIVED");
    expect(lines(received.note)).toHaveLength(4);

    // อีกใบ: ยกเลิกก่อนรับของ
    const second = await createPO(
      apiRequest("/api/purchase-orders", {
        key: rawKey,
        method: "POST",
        body: {
          supplierId: supplier.id,
          items: [{ productId: product.id, quantity: 1, unitCost: "1" }],
        },
      }),
      noParams,
    );
    const po2 = (await second.json()).data;
    const cancelled = (
      await (await send(cancelPO, `/api/purchase-orders/${po2.id}/cancel`, po2.id)).json()
    ).data;
    expect(cancelled.note).toContain("ยกเลิกใบสั่งซื้อ");
  });
});
