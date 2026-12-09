import { describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { GET as listAlerts } from "@/app/api/alerts/low-stock/route";
import { POST as ackAlert } from "@/app/api/alerts/low-stock/[id]/acknowledge/route";
import { POST as createSale } from "@/app/api/sales/orders/route";
import { POST as receiveStock } from "@/app/api/stock/receipts/route";
import { POST as adjust } from "@/app/api/stock/adjustments/route";
import {
  ALL_SCOPES,
  apiRequest,
  createTenantWithKey,
  noParams,
  withId,
} from "./helpers";

async function setup(stock: number, reorderLevel: number) {
  const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
  const product = await prisma.product.create({
    data: { tenantId: tenant.id, sku: `S-${Math.random().toString(36).slice(2, 8)}`, name: "P", price: "5.00", stock, reorderLevel },
  });
  return { tenant, key: rawKey, product };
}

const sell = (key: string, productId: string, quantity: number) =>
  createSale(
    apiRequest("/api/sales/orders", { key, method: "POST", body: { items: [{ productId, quantity }] } }),
    noParams,
  );

const open = async (key: string) =>
  (await (await listAlerts(apiRequest("/api/alerts/low-stock", { key }), noParams)).json()).data;

describe("low stock alerts", () => {
  it("opens exactly one alert when stock reaches reorderLevel, not on each further sale", async () => {
    const { key, product } = await setup(10, 5);
    await sell(key, product.id, 3); // 7: ยังไม่ต่ำ
    expect(await open(key)).toHaveLength(0);

    await sell(key, product.id, 2); // 5: ถึงระดับ
    const alerts = await open(key);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].stock).toBe(5);
    expect(alerts[0].product.id).toBe(product.id);

    await sell(key, product.id, 1); // 4: ต่ำต่อ ไม่สร้างซ้ำ
    expect(await open(key)).toHaveLength(1);
  });

  it("does not create duplicate alerts under concurrent sales", async () => {
    const { key, product } = await setup(20, 15);
    await Promise.all(Array.from({ length: 6 }, () => sell(key, product.id, 1)));
    expect(await open(key)).toHaveLength(1);
  });

  it("closes the alert automatically when stock recovers above the level", async () => {
    const { key, product } = await setup(5, 5);
    await sell(key, product.id, 1);
    expect(await open(key)).toHaveLength(1);

    await receiveStock(
      apiRequest("/api/stock/receipts", { key, method: "POST", body: { productId: product.id, quantity: 20 } }),
      noParams,
    );
    expect(await open(key)).toHaveLength(0);
  });

  it("opens an alert on adjustments too, and ignores products without a reorderLevel", async () => {
    const { key, product } = await setup(10, 5);
    await adjust(
      apiRequest("/api/stock/adjustments", { key, method: "POST", body: { productId: product.id, newStock: 2, note: "count" } }),
      noParams,
    );
    expect(await open(key)).toHaveLength(1);

    const none = await setup(3, 0);
    await sell(none.key, none.product.id, 3);
    expect(await open(none.key)).toHaveLength(0);
  });

  it("acknowledge closes it; a new alert opens on the next stock change", async () => {
    const { key, product } = await setup(6, 5);
    await sell(key, product.id, 1);
    const [alert] = await open(key);

    const ack = await ackAlert(apiRequest(`/api/alerts/low-stock/${alert.id}/acknowledge`, { key, method: "POST" }), withId(alert.id));
    expect(ack.status).toBe(200);
    expect(await open(key)).toHaveLength(0);

    const again = await ackAlert(apiRequest(`/api/alerts/low-stock/${alert.id}/acknowledge`, { key, method: "POST" }), withId(alert.id));
    expect(again.status).toBe(409);

    await sell(key, product.id, 1);
    expect(await open(key)).toHaveLength(1);
  });

  it("is tenant-scoped", async () => {
    const a = await setup(5, 5);
    const b = await setup(50, 5);
    await sell(a.key, a.product.id, 1);
    const [alert] = await open(a.key);

    expect(await open(b.key)).toHaveLength(0);
    const res = await ackAlert(apiRequest(`/api/alerts/low-stock/${alert.id}/acknowledge`, { key: b.key, method: "POST" }), withId(alert.id));
    expect(res.status).toBe(404);
  });

  it("requires the alerts scopes", async () => {
    const { rawKey } = await createTenantWithKey(["products:read"]);
    const res = await listAlerts(apiRequest("/api/alerts/low-stock", { key: rawKey }), noParams);
    expect(res.status).toBe(403);
  });
});
