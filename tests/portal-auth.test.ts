import { describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { hashPassword, verifyPassword } from "@/lib/portal/password";
import {
  authenticate,
  createSessionRecord,
  deleteSessionByToken,
  findUserBySessionToken,
  registerOwner,
} from "@/lib/portal/auth-service";
import { createApiKey } from "@/lib/auth/key-service";

const uniq = () => Math.random().toString(36).slice(2, 10);
const signup = (email = `${uniq()}@example.com`, password = "password123") =>
  registerOwner({ companyName: "Acme", name: "Owner", email, password });

describe("portal auth", () => {
  it("hashes passwords with salt and verifies them", async () => {
    const h1 = await hashPassword("secret-pass");
    const h2 = await hashPassword("secret-pass");
    expect(h1).not.toBe(h2);
    expect(await verifyPassword("secret-pass", h1)).toBe(true);
    expect(await verifyPassword("wrong", h1)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });

  it("sign-up creates a tenant + user; email is case-insensitive and unique", async () => {
    const email = `${uniq()}@Example.com`;
    const { user, tenant } = await signup(email);
    expect(user.tenantId).toBe(tenant.id);
    expect(tenant.id.length).toBeGreaterThan(5);
    expect(user.email).toBe(email.toLowerCase());
    expect(user.passwordHash).not.toContain("password123");

    await expect(signup(email.toUpperCase())).rejects.toMatchObject({ status: 409 });
  });

  it("validates sign-up input", async () => {
    await expect(signup("not-an-email")).rejects.toMatchObject({ status: 400 });
    await expect(signup(`${uniq()}@example.com`, "short")).rejects.toMatchObject({ status: 400 });
    await expect(
      registerOwner({ companyName: " ", name: "x", email: `${uniq()}@example.com`, password: "password123" }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("login succeeds with the right password and fails otherwise", async () => {
    const { user } = await signup();
    expect((await authenticate(user.email, "password123")).id).toBe(user.id);
    await expect(authenticate(user.email, "nope-nope")).rejects.toMatchObject({ status: 401 });
    await expect(authenticate(`${uniq()}@example.com`, "password123")).rejects.toMatchObject({ status: 401 });
  });

  it("rate limits repeated login attempts", async () => {
    const email = `${uniq()}@example.com`;
    const results: number[] = [];
    for (let i = 0; i < 12; i++) {
      results.push(await authenticate(email, "bad-password").then(() => 200, (e) => e.status));
    }
    expect(results.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(results.slice(10)).toEqual([429, 429]);
  });

  it("sessions: valid, deleted, and expired", async () => {
    const { user } = await signup();
    const { token } = await createSessionRecord(user.id);
    expect((await findUserBySessionToken(token))?.id).toBe(user.id);

    // ในฐานเก็บเฉพาะ hash ไม่ใช่ token จริง
    expect(await prisma.session.count({ where: { tokenHash: token } })).toBe(0);

    await deleteSessionByToken(token);
    expect(await findUserBySessionToken(token)).toBeNull();

    const expired = await createSessionRecord(user.id);
    await prisma.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await findUserBySessionToken(expired.token)).toBeNull();
    expect(await findUserBySessionToken("not-a-token")).toBeNull();
  });

  it("a key created for user A lives in tenant A only", async () => {
    const a = await signup();
    const b = await signup();
    const { apiKey } = await prisma.$transaction((tx) =>
      createApiKey(tx, {
        tenantId: a.user.tenantId,
        name: "portal key",
        scopes: ["products:read"],
        actor: { clientName: "portal:a", method: "PORTAL", path: "/dashboard/keys" },
      }),
    );
    expect(apiKey.tenantId).toBe(a.tenant.id);
    expect(await prisma.apiKey.count({ where: { tenantId: b.tenant.id } })).toBe(0);
  });
});
