import { describe, expect, it } from "vitest";
import { GET as listProducts } from "@/app/api/products/route";
import { GET as getProduct } from "@/app/api/products/[id]/route";
import {
  apiRequest,
  createProduct,
  createTenantWithKey,
  noParams,
  withId,
} from "./helpers";

describe("API key auth", () => {
  it("returns 401 without a key", async () => {
    const res = await listProducts(apiRequest("/api/products"), noParams);
    expect(res.status).toBe(401);
  });

  it("returns 401 for an unknown key", async () => {
    const res = await listProducts(
      apiRequest("/api/products", { key: "erp_test_nope" }),
      noParams,
    );
    expect(res.status).toBe(401);
  });

  it("returns 403 when the scope is missing", async () => {
    const { rawKey } = await createTenantWithKey(["sales:read"]);
    const res = await listProducts(
      apiRequest("/api/products", { key: rawKey }),
      noParams,
    );
    expect(res.status).toBe(403);
  });

  it("returns 200 with the right scope", async () => {
    const { rawKey } = await createTenantWithKey(["products:read"]);
    const res = await listProducts(
      apiRequest("/api/products", { key: rawKey }),
      noParams,
    );
    expect(res.status).toBe(200);
  });
});

describe("tenant isolation", () => {
  it("does not list or fetch another tenant's products", async () => {
    const a = await createTenantWithKey(["products:read"]);
    const b = await createTenantWithKey(["products:read"]);
    const productOfA = await createProduct(a.tenant.id);

    const list = await listProducts(
      apiRequest("/api/products", { key: b.rawKey }),
      noParams,
    );
    const body = await list.json();
    expect(JSON.stringify(body)).not.toContain(productOfA.id);

    const single = await getProduct(
      apiRequest(`/api/products/${productOfA.id}`, { key: b.rawKey }),
      withId(productOfA.id),
    );
    expect(single.status).toBe(404);

    const own = await getProduct(
      apiRequest(`/api/products/${productOfA.id}`, { key: a.rawKey }),
      withId(productOfA.id),
    );
    expect(own.status).toBe(200);
  });
});
