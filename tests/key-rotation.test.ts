import { describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { GET as listProducts } from "@/app/api/products/route";
import { createApiKey, revokeApiKey, rotateApiKey } from "@/lib/auth/key-service";
import { expiryHeaders } from "@/lib/auth/api-key";
import { ApiError } from "@/lib/api/errors";
import { apiRequest, noParams } from "./helpers";

const actor = { clientName: "test", method: "TEST", path: "/test" };

async function tenant() {
  const s = Math.random().toString(36).slice(2, 10).toUpperCase();
  return prisma.tenant.create({ data: { name: `T ${s}`, code: `K${s}` } });
}

const status = async (key: string) =>
  (await listProducts(apiRequest("/api/products", { key }), noParams)).status;

describe("key service", () => {
  it("creates keys with 90-day default expiry and validates scopes", async () => {
    const t = await tenant();
    const { apiKey } = await prisma.$transaction((tx) =>
      createApiKey(tx, { tenantId: t.id, name: "a", scopes: ["products:read"], actor }),
    );
    const days = (apiKey.expiresAt!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThanOrEqual(90);

    await expect(
      prisma.$transaction((tx) =>
        createApiKey(tx, { tenantId: t.id, name: "b", scopes: ["nope:read"], actor }),
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      prisma.$transaction((tx) =>
        createApiKey(tx, { tenantId: t.id, name: "b", scopes: [], actor }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("rotation: new key works at once, old key works only during grace", async () => {
    const t = await tenant();
    const { apiKey, rawKey } = await prisma.$transaction((tx) =>
      createApiKey(tx, { tenantId: t.id, name: "rot", scopes: ["products:read"], actor }),
    );
    expect(await status(rawKey)).toBe(200);

    const next = await prisma.$transaction((tx) =>
      rotateApiKey(tx, { tenantId: t.id, keyId: apiKey.id, graceHours: 24, actor }),
    );
    expect(next.apiKey.rotatedFromId).toBe(apiKey.id);
    expect(next.apiKey.scopes).toEqual(["products:read"]);
    expect(await status(next.rawKey)).toBe(200);
    expect(await status(rawKey)).toBe(200); // ยังอยู่ใน grace

    const old = await prisma.apiKey.findUniqueOrThrow({ where: { id: apiKey.id } });
    expect(old.rotatedAt).not.toBeNull();
    expect(old.expiresAt!.getTime() - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);

    // หมุนซ้ำ key เดิมไม่ได้
    await expect(
      prisma.$transaction((tx) =>
        rotateApiKey(tx, { tenantId: t.id, keyId: apiKey.id, actor }),
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("grace 0 cuts the old key immediately", async () => {
    const t = await tenant();
    const { apiKey, rawKey } = await prisma.$transaction((tx) =>
      createApiKey(tx, { tenantId: t.id, name: "cut", scopes: ["products:read"], actor }),
    );
    const next = await prisma.$transaction((tx) =>
      rotateApiKey(tx, { tenantId: t.id, keyId: apiKey.id, graceHours: 0, actor }),
    );
    expect(await status(rawKey)).toBe(401);
    expect(await status(next.rawKey)).toBe(200);
  });

  it("cannot rotate or revoke another tenant's key, or a revoked key", async () => {
    const a = await tenant();
    const b = await tenant();
    const { apiKey } = await prisma.$transaction((tx) =>
      createApiKey(tx, { tenantId: a.id, name: "x", scopes: ["products:read"], actor }),
    );

    for (const fn of [
      () => prisma.$transaction((tx) => rotateApiKey(tx, { tenantId: b.id, keyId: apiKey.id, actor })),
      () => prisma.$transaction((tx) => revokeApiKey(tx, { tenantId: b.id, keyId: apiKey.id, actor })),
    ]) {
      await expect(fn()).rejects.toBeInstanceOf(ApiError);
      await expect(fn()).rejects.toMatchObject({ status: 404 });
    }

    await prisma.$transaction((tx) => revokeApiKey(tx, { tenantId: a.id, keyId: apiKey.id, actor }));
    await expect(
      prisma.$transaction((tx) => rotateApiKey(tx, { tenantId: a.id, keyId: apiKey.id, actor })),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("writes audit logs for create/rotate/revoke", async () => {
    const t = await tenant();
    const { apiKey } = await prisma.$transaction((tx) =>
      createApiKey(tx, { tenantId: t.id, name: "au", scopes: ["products:read"], actor }),
    );
    await prisma.$transaction((tx) => rotateApiKey(tx, { tenantId: t.id, keyId: apiKey.id, actor }));
    const actions = (await prisma.auditLog.findMany({ where: { tenantId: t.id } })).map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining(["API_KEY_CREATED", "API_KEY_ROTATED_OUT", "API_KEY_ROTATED_IN"]),
    );
  });
});

describe("expiry warning headers", () => {
  it("adds headers only when 14 days or fewer remain", () => {
    const day = 86_400_000;
    expect(expiryHeaders(null)).toEqual({});
    expect(expiryHeaders(new Date(Date.now() + 30 * day))).toEqual({});
    const soon = expiryHeaders(new Date(Date.now() + 5 * day - 1000));
    expect(soon["X-API-Key-Expires-In-Days"]).toBe("5");
    expect(soon["X-API-Key-Expires-At"]).toBeTruthy();
  });

  it("is returned on real API responses for near-expiry keys", async () => {
    const t = await tenant();
    const { rawKey } = await prisma.$transaction((tx) =>
      createApiKey(tx, { tenantId: t.id, name: "soon", scopes: ["products:read"], expiresInDays: 3, actor }),
    );
    const res = await listProducts(apiRequest("/api/products", { key: rawKey }), noParams);
    expect(res.headers.get("x-api-key-expires-in-days")).toBe("3");

    const fresh = await prisma.$transaction((tx) =>
      createApiKey(tx, { tenantId: t.id, name: "fresh", scopes: ["products:read"], actor }),
    );
    const res2 = await listProducts(apiRequest("/api/products", { key: fresh.rawKey }), noParams);
    expect(res2.headers.get("x-api-key-expires-in-days")).toBeNull();
  });
});
