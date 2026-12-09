import { describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { POST as createSale } from "@/app/api/sales/orders/route";
import { POST as cancelSale } from "@/app/api/sales/orders/[id]/cancel/route";
import {
  apiRequest,
  createProduct,
  createTenantWithKey,
  noParams,
  withId,
} from "./helpers";

const scopes = ["sales:write", "sales:cancel"];

describe("sales orders", () => {
  it("deducts stock, records a SALE movement and computes the total", async () => {
    const { tenant, rawKey } = await createTenantWithKey(scopes);
    const product = await createProduct(tenant.id, { price: "12.50", stock: 10 });

    const res = await createSale(
      apiRequest("/api/sales/orders", {
        key: rawKey,
        method: "POST",
        body: { items: [{ productId: product.id, quantity: 4 }] },
      }),
      noParams,
    );

    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.total).toBe("50");

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(6);
    expect(
      await prisma.stockMovement.count({
        where: { productId: product.id, type: "SALE" },
      }),
    ).toBe(1);
  });

  it("rejects a sale that exceeds stock and leaves stock untouched", async () => {
    const { tenant, rawKey } = await createTenantWithKey(scopes);
    const product = await createProduct(tenant.id, { stock: 2 });

    const res = await createSale(
      apiRequest("/api/sales/orders", {
        key: rawKey,
        method: "POST",
        body: { items: [{ productId: product.id, quantity: 3 }] },
      }),
      noParams,
    );

    expect(res.status).toBe(409);
    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(2);
  });

  it("never oversells under concurrent requests", async () => {
    const { tenant, rawKey } = await createTenantWithKey(scopes);
    const product = await createProduct(tenant.id, { stock: 5 });

    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        createSale(
          apiRequest("/api/sales/orders", {
            key: rawKey,
            method: "POST",
            body: { items: [{ productId: product.id, quantity: 1 }] },
          }),
          noParams,
        ),
      ),
    );

    const ok = responses.filter((r) => r.status === 201).length;
    expect(ok).toBe(5);
    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(0);
  });

  it("cancels once, returns stock once", async () => {
    const { tenant, rawKey } = await createTenantWithKey(scopes);
    const product = await createProduct(tenant.id, { stock: 5 });

    const created = await createSale(
      apiRequest("/api/sales/orders", {
        key: rawKey,
        method: "POST",
        body: { items: [{ productId: product.id, quantity: 3 }] },
      }),
      noParams,
    );
    const { data: order } = await created.json();

    const cancel = () =>
      cancelSale(
        apiRequest(`/api/sales/orders/${order.id}/cancel`, {
          key: rawKey,
          method: "POST",
        }),
        withId(order.id),
      );

    expect((await cancel()).status).toBe(200);
    expect((await cancel()).status).toBe(409);

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(5);
    expect(
      await prisma.stockMovement.count({
        where: { productId: product.id, type: "RETURN" },
      }),
    ).toBe(1);
  });

  it("cannot sell another tenant's product", async () => {
    const a = await createTenantWithKey(scopes);
    const b = await createTenantWithKey(scopes);
    const productOfA = await createProduct(a.tenant.id, { stock: 5 });

    const res = await createSale(
      apiRequest("/api/sales/orders", {
        key: b.rawKey,
        method: "POST",
        body: { items: [{ productId: productOfA.id, quantity: 1 }] },
      }),
      noParams,
    );

    expect(res.status).toBe(404);
  });
});
