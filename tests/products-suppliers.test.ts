import { describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import {
  GET as listProducts,
  POST as createProduct,
} from "@/app/api/products/route";
import { PATCH as patchProduct } from "@/app/api/products/[id]/route";
import {
  GET as listSuppliers,
  POST as createSupplier,
} from "@/app/api/suppliers/route";
import {
  GET as getSupplier,
  PATCH as patchSupplier,
} from "@/app/api/suppliers/[id]/route";
import { GET as getSale, } from "@/app/api/sales/orders/[id]/route";
import { POST as createSale } from "@/app/api/sales/orders/route";
import {
  ALL_SCOPES,
  apiRequest,
  createProduct as seedProduct,
  createTenantWithKey,
  noParams,
  withId,
} from "./helpers";

const postProduct = (key: string, body: unknown) =>
  createProduct(
    apiRequest("/api/products", { key, method: "POST", body }),
    noParams,
  );

describe("products", () => {
  it("creates a product with stock 0 and writes an audit log", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);

    const res = await postProduct(rawKey, {
      sku: " A-1 ",
      name: " Widget ",
      price: "19.90",
      reorderLevel: 3,
    });
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data).toMatchObject({
      sku: "A-1",
      name: "Widget",
      price: "19.9",
      stock: 0,
      reorderLevel: 3,
    });

    expect(
      await prisma.auditLog.count({
        where: {
          tenantId: tenant.id,
          action: "PRODUCT_CREATED",
          resourceId: data.id,
        },
      }),
    ).toBe(1);
  });

  it("rejects bad input", async () => {
    const { rawKey } = await createTenantWithKey(ALL_SCOPES);

    for (const body of [
      { name: "x", price: "1" },
      { sku: "s", price: "1" },
      { sku: "s", name: "x", price: "-1" },
      { sku: "s", name: "x", price: "1.999" },
      { sku: "s", name: "x", price: "123456789" },
      { sku: "s", name: "x", price: "1", reorderLevel: -1 },
      { sku: "s", name: "x", price: "1", reorderLevel: 1.5 },
    ]) {
      expect((await postProduct(rawKey, body)).status).toBe(400);
    }

    const badJson = await createProduct(
      new Request("http://localhost/api/products", {
        method: "POST",
        headers: { authorization: `Bearer ${rawKey}` },
        body: "{not json",
      }),
      noParams,
    );
    expect(badJson.status).toBe(400);
  });

  it("enforces SKU uniqueness per tenant only", async () => {
    const a = await createTenantWithKey(ALL_SCOPES);
    const b = await createTenantWithKey(ALL_SCOPES);
    const body = { sku: "SAME", name: "x", price: "1" };

    expect((await postProduct(a.rawKey, body)).status).toBe(201);
    expect((await postProduct(a.rawKey, body)).status).toBe(409);
    expect((await postProduct(b.rawKey, body)).status).toBe(201);
  });

  it("updates fields, rejects empty/invalid patches and unknown ids", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await seedProduct(tenant.id, { stock: 4 });

    const patch = (id: string, body: unknown) =>
      patchProduct(
        apiRequest(`/api/products/${id}`, { key: rawKey, method: "PATCH", body }),
        withId(id),
      );

    const ok = await patch(product.id, {
      name: "New",
      price: "5.50",
      isActive: false,
    });
    expect(ok.status).toBe(200);
    expect((await ok.json()).data).toMatchObject({
      name: "New",
      price: "5.5",
      isActive: false,
      stock: 4,
    });

    expect((await patch(product.id, {})).status).toBe(400);
    expect((await patch(product.id, { price: "abc" })).status).toBe(400);
    expect((await patch(product.id, { isActive: "yes" })).status).toBe(400);
    expect((await patch("does-not-exist", { name: "x" })).status).toBe(404);
  });

  it("cannot change stock through PATCH", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await seedProduct(tenant.id, { stock: 4 });

    const res = await patchProduct(
      apiRequest(`/api/products/${product.id}`, {
        key: rawKey,
        method: "PATCH",
        body: { stock: 999 },
      }),
      withId(product.id),
    );
    expect(res.status).toBe(400);
    expect(
      (await prisma.product.findUniqueOrThrow({ where: { id: product.id } }))
        .stock,
    ).toBe(4);
  });

  it("searches, filters by isActive and paginates", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    await seedProduct(tenant.id, { sku: "APPLE-1" });
    await seedProduct(tenant.id, { sku: "APPLE-2" });
    const inactive = await seedProduct(tenant.id, { sku: "PEAR-1" });
    await prisma.product.update({
      where: { id: inactive.id },
      data: { isActive: false },
    });

    const get = async (qs: string) =>
      (
        await listProducts(
          apiRequest(`/api/products${qs}`, { key: rawKey }),
          noParams,
        )
      ).json();

    expect((await get("?q=apple")).pagination.total).toBe(2);
    expect((await get("?isActive=false")).data[0].sku).toBe("PEAR-1");
    const page = await get("?limit=2&page=2");
    expect(page.data).toHaveLength(1);
    expect(page.pagination).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
  });
});

describe("suppliers", () => {
  it("creates, reads, updates and clears optional fields", async () => {
    const { rawKey } = await createTenantWithKey(ALL_SCOPES);

    const created = await createSupplier(
      apiRequest("/api/suppliers", {
        key: rawKey,
        method: "POST",
        body: {
          supplierCode: "S-1",
          name: "Acme",
          email: "a@acme.test",
          phone: "081",
        },
      }),
      noParams,
    );
    expect(created.status).toBe(201);
    const id = (await created.json()).data.id as string;

    const patch = (body: unknown) =>
      patchSupplier(
        apiRequest(`/api/suppliers/${id}`, { key: rawKey, method: "PATCH", body }),
        withId(id),
      );

    const cleared = await patch({ email: null, phone: "" });
    expect((await cleared.json()).data).toMatchObject({ email: null, phone: null });

    expect((await patch({ email: "not-an-email" })).status).toBe(400);
    expect((await patch({ name: "  " })).status).toBe(400);
    expect((await patch({})).status).toBe(400);

    const deactivated = await patch({ isActive: false });
    expect((await deactivated.json()).data.isActive).toBe(false);

    const got = await getSupplier(
      apiRequest(`/api/suppliers/${id}`, { key: rawKey }),
      withId(id),
    );
    expect((await got.json()).data.name).toBe("Acme");

    const missing = await getSupplier(
      apiRequest("/api/suppliers/nope", { key: rawKey }),
      withId("nope"),
    );
    expect(missing.status).toBe(404);
  });

  it("rejects duplicate codes per tenant and invalid input", async () => {
    const a = await createTenantWithKey(ALL_SCOPES);
    const b = await createTenantWithKey(ALL_SCOPES);
    const make = (key: string, body: unknown) =>
      createSupplier(
        apiRequest("/api/suppliers", { key, method: "POST", body }),
        noParams,
      );

    expect((await make(a.rawKey, { supplierCode: "X", name: "n" })).status).toBe(201);
    expect((await make(a.rawKey, { supplierCode: "X", name: "n" })).status).toBe(409);
    expect((await make(b.rawKey, { supplierCode: "X", name: "n" })).status).toBe(201);
    expect((await make(a.rawKey, { name: "n" })).status).toBe(400);
    expect(
      (await make(a.rawKey, { supplierCode: "Y", name: "n", email: "bad" })).status,
    ).toBe(400);
  });

  it("lists with search and isActive filter", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    await prisma.supplier.createMany({
      data: [
        { tenantId: tenant.id, supplierCode: "ALPHA", name: "Alpha Co" },
        { tenantId: tenant.id, supplierCode: "BETA", name: "Beta Co", isActive: false },
      ],
    });

    const get = async (qs: string) =>
      (
        await listSuppliers(
          apiRequest(`/api/suppliers${qs}`, { key: rawKey }),
          noParams,
        )
      ).json();

    expect((await get("?q=alp")).pagination.total).toBe(1);
    expect((await get("?isActive=false")).data[0].supplierCode).toBe("BETA");
  });
});

describe("sales order detail", () => {
  it("returns the order with items and 404 for unknown ids", async () => {
    const { tenant, rawKey } = await createTenantWithKey(ALL_SCOPES);
    const product = await seedProduct(tenant.id, { price: "3.00", stock: 5 });

    const created = await createSale(
      apiRequest("/api/sales/orders", {
        key: rawKey,
        method: "POST",
        body: { items: [{ productId: product.id, quantity: 2 }] },
      }),
      noParams,
    );
    const order = (await created.json()).data;
    expect(order.orderNumber).toMatch(/^SO-\d{6}-0001$/);

    const res = await getSale(
      apiRequest(`/api/sales/orders/${order.id}`, { key: rawKey }),
      withId(order.id),
    );
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.total).toBe("6");
    expect(data.items).toHaveLength(1);

    const missing = await getSale(
      apiRequest("/api/sales/orders/nope", { key: rawKey }),
      withId("nope"),
    );
    expect(missing.status).toBe(404);
  });
});
