import { describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { POST as adjust } from "@/app/api/stock/adjustments/route";
import { POST as receive } from "@/app/api/stock/receipts/route";
import { GET as movements } from "@/app/api/stock/movements/route";
import { GET as stockReport } from "@/app/api/reports/stock/route";
import {
  ALL_SCOPES,
  apiRequest,
  createProduct,
  createTenantWithKey,
  noParams,
} from "./helpers";

const adjustReq = (key: string, body: unknown) =>
  adjust(
    apiRequest("/api/stock/adjustments", { key, method: "POST", body }),
    noParams,
  );

describe("stock adjustments", () => {
  it("applies a signed delta and records an ADJUSTMENT movement", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await createProduct(tenant.id, { stock: 10 });

    const res = await adjustReq(rawKey, {
      productId: product.id,
      delta: -3,
      note: "count",
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data.previousStock).toBe(10);
    expect(data.product.stock).toBe(7);
    expect(data.movement.quantity).toBe(-3);
  });

  it("computes the delta from newStock", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await createProduct(tenant.id, { stock: 10 });

    const res = await adjustReq(rawKey, {
      productId: product.id,
      newStock: 15,
      note: "recount",
    });
    expect((await res.json()).data.movement.quantity).toBe(5);
  });

  it("rejects negative results, no-ops and bad input", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await createProduct(tenant.id, { stock: 2 });

    expect(
      (await adjustReq(rawKey, { productId: product.id, delta: -3, note: "x" }))
        .status,
    ).toBe(409);
    expect(
      (await adjustReq(rawKey, { productId: product.id, newStock: 2, note: "x" }))
        .status,
    ).toBe(400);
    expect(
      (await adjustReq(rawKey, { productId: product.id, delta: 1 })).status,
    ).toBe(400);
    expect(
      (
        await adjustReq(rawKey, {
          productId: product.id,
          delta: 1,
          newStock: 5,
          note: "x",
        })
      ).status,
    ).toBe(400);

    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(2);
  });

  it("keeps stock consistent under concurrent adjustments", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await createProduct(tenant.id, { stock: 5 });

    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        adjustReq(rawKey, { productId: product.id, delta: -1, note: "x" }),
      ),
    );

    expect(responses.filter((r) => r.status === 201).length).toBe(5);
    const after = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
    });
    expect(after.stock).toBe(0);
  });
});

describe("stock receipts, movements and report", () => {
  it("receives stock and lists it in movements and the report", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await createProduct(tenant.id, { stock: 0 });
    await prisma.product.update({
      where: { id: product.id },
      data: { reorderLevel: 20 },
    });

    const res = await receive(
      apiRequest("/api/stock/receipts", {
        key: rawKey,
        method: "POST",
        body: { productId: product.id, quantity: 12 },
      }),
      noParams,
    );
    expect(res.status).toBe(201);
    expect((await res.json()).data.product.stock).toBe(12);

    const list = await movements(
      apiRequest(`/api/stock/movements?productId=${product.id}&type=RECEIPT`, {
        key: rawKey,
      }),
      noParams,
    );
    expect((await list.json()).pagination.total).toBe(1);

    const report = await stockReport(
      apiRequest("/api/reports/stock", { key: rawKey }),
      noParams,
    );
    const { data } = await report.json();
    expect(data.totalUnits).toBe(12);
    expect(data.lowStock.map((p: { id: string }) => p.id)).toContain(product.id);
  });

  it("rejects non-positive quantity", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await createProduct(tenant.id);

    const res = await receive(
      apiRequest("/api/stock/receipts", {
        key: rawKey,
        method: "POST",
        body: { productId: product.id, quantity: 0 },
      }),
      noParams,
    );
    expect(res.status).toBe(400);
  });
});
