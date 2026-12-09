import { afterEach, describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { GET as listProducts } from "@/app/api/products/route";
import { handleRouteError } from "@/lib/api/errors";
import { checkRateLimit } from "@/lib/rate-limit";
import { apiRequest, createTenantWithKey, noParams } from "./helpers";

const call = (key: string) =>
  listProducts(apiRequest("/api/products", { key }), noParams);

describe("key and tenant lifecycle", () => {
  it("rejects expired keys with 401", async () => {
    const { tenant, rawKey } = await createTenantWithKey(["products:read"]);
    await prisma.apiKey.updateMany({
      where: { tenantId: tenant.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    expect((await call(rawKey)).status).toBe(401);
  });

  it("rejects revoked keys with 401", async () => {
    const { tenant, rawKey } = await createTenantWithKey(["products:read"]);
    expect((await call(rawKey)).status).toBe(200);

    await prisma.apiKey.updateMany({
      where: { tenantId: tenant.id },
      data: { isActive: false },
    });
    expect((await call(rawKey)).status).toBe(401);
  });

  it("rejects keys of an inactive tenant with 403", async () => {
    const { tenant, rawKey } = await createTenantWithKey(["products:read"]);
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { isActive: false },
    });

    const res = await call(rawKey);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Tenant is inactive");
  });

  it("records lastUsedAt on first use", async () => {
    const { tenant, rawKey } = await createTenantWithKey(["products:read"]);
    await call(rawKey);

    const key = await prisma.apiKey.findFirstOrThrow({
      where: { tenantId: tenant.id },
    });
    expect(key.lastUsedAt).not.toBeNull();
  });
});

describe("rate limit", () => {
  const original = process.env.RATE_LIMIT_PER_MINUTE;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.RATE_LIMIT_PER_MINUTE;
    } else {
      process.env.RATE_LIMIT_PER_MINUTE = original;
    }
  });

  it("returns 429 with Retry-After once the limit is exceeded", async () => {
    process.env.RATE_LIMIT_PER_MINUTE = "3";
    const { rawKey } = await createTenantWithKey(["products:read"]);

    const first = await call(rawKey);
    expect(first.status).toBe(200);
    expect(first.headers.get("x-ratelimit-limit")).toBe("3");
    expect(first.headers.get("x-ratelimit-remaining")).toBe("2");

    expect((await call(rawKey)).status).toBe(200);
    expect((await call(rawKey)).status).toBe(200);

    const blocked = await call(rawKey);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).code).toBe("RATE_LIMITED");
    expect(blocked.headers.get("x-ratelimit-remaining")).toBe("0");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });

  it("limits each key independently", async () => {
    process.env.RATE_LIMIT_PER_MINUTE = "1";
    const a = await createTenantWithKey(["products:read"]);
    const b = await createTenantWithKey(["products:read"]);

    expect((await call(a.rawKey)).status).toBe(200);
    expect((await call(a.rawKey)).status).toBe(429);
    expect((await call(b.rawKey)).status).toBe(200);
  });

  it("allows exactly `limit` requests under concurrency", async () => {
    // key สุ่มใหม่ทุกครั้งที่รัน (ฐานทดสอบเก็บข้อมูลข้ามรอบ) แต่ใช้ key เดียวกันทั้ง 12 คำขอ
    const keyId = `concurrent-${Math.random().toString(36).slice(2)}`;
    const results = await Promise.all(
      Array.from({ length: 12 }, () => checkRateLimit(keyId, 5)),
    );

    expect(results.filter((r) => r.allowed)).toHaveLength(5);
  });

  it("starts a fresh window after the previous one expires", async () => {
    const keyId = `window-${Math.random().toString(36).slice(2)}`;

    expect((await checkRateLimit(keyId, 1, 1000)).allowed).toBe(true);
    expect((await checkRateLimit(keyId, 1, 1000)).allowed).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 1200));

    const again = await checkRateLimit(keyId, 1, 1000);
    expect(again.allowed).toBe(true);
    expect(again.remaining).toBe(0);
  });
});

describe("handleRouteError", () => {
  it("rethrows Next.js internal signals instead of returning 500", () => {
    const signal = Object.assign(new Error("bail"), {
      digest: "NEXT_PRERENDER_INTERRUPTED",
    });

    expect(() => handleRouteError(signal, "failed")).toThrow(signal);
  });

  it("maps unknown errors to a generic 500", async () => {
    const res = handleRouteError(new Error("boom"), "Something failed");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Something failed", code: "INTERNAL_ERROR" });
  });
});
