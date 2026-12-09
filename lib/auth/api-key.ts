import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";
import {
  checkRateLimit,
  rateLimitHeaders,
  type RateLimitResult,
} from "@/lib/rate-limit";

/** ข้อมูลของ API key ที่ผ่านการตรวจแล้ว ใช้ได้ใน handler */
export type ApiKeyAuth = {
  apiKeyId: string;
  clientName: string;
  /** ทุก query ต้องกรองด้วยค่านี้ */
  tenantId: string;
};

type ApiKeyCheck =
  | ({
      ok: true;
      rateLimit: RateLimitResult;
      expiresAt: Date | null;
    } & ApiKeyAuth)
  | {
      ok: false;
      status: 401 | 403 | 429;
      error: string;
      headers?: Record<string, string>;
    };

/** เตือนผ่าน header เมื่อ key เหลืออายุไม่เกินจำนวนวันนี้ */
export const EXPIRY_WARNING_DAYS = 14;

/** header เตือน key ใกล้หมดอายุ (ว่างถ้าไม่มีวันหมดอายุหรือยังเหลืออีกนาน) */
export function expiryHeaders(expiresAt: Date | null): Record<string, string> {
  if (!expiresAt) return {};

  const daysLeft = Math.max(
    0,
    Math.ceil((expiresAt.getTime() - Date.now()) / 86_400_000),
  );

  if (daysLeft > EXPIRY_WARNING_DAYS) return {};

  return {
    "X-API-Key-Expires-At": expiresAt.toISOString(),
    "X-API-Key-Expires-In-Days": String(daysLeft),
  };
}

/** อัปเดต lastUsedAt อย่างมากหนึ่งครั้งต่อนาทีต่อ key เพื่อไม่ให้ทุก request ต้องเขียน DB */
const LAST_USED_REFRESH_MS = 60_000;

export function hashApiKey(rawKey: string) {
  return createHash("sha256").update(rawKey).digest("hex");
}

export async function requireApiKey(
  request: Request,
  requiredScope: string,
): Promise<ApiKeyCheck> {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  const rawKey = match?.[1]?.trim();

  if (!rawKey) {
    return { ok: false, status: 401, error: "Missing or invalid API key" };
  }

  const apiKey = await prisma.apiKey.findUnique({
    where: { keyHash: hashApiKey(rawKey) },
    include: { tenant: { select: { isActive: true } } },
  });

  if (
    !apiKey ||
    !apiKey.isActive ||
    (apiKey.expiresAt !== null && apiKey.expiresAt <= new Date())
  ) {
    return { ok: false, status: 401, error: "Missing or invalid API key" };
  }

  if (!apiKey.tenant.isActive) {
    return { ok: false, status: 403, error: "Tenant is inactive" };
  }

  if (!apiKey.scopes.includes(requiredScope)) {
    return { ok: false, status: 403, error: "Insufficient API key scope" };
  }

  const rateLimit = await checkRateLimit(apiKey.id);

  if (!rateLimit.allowed) {
    return {
      ok: false,
      status: 429,
      error: `Too many requests. Retry after ${rateLimit.retryAfterSeconds} seconds.`,
      headers: rateLimitHeaders(rateLimit),
    };
  }

  const now = Date.now();

  if (
    apiKey.lastUsedAt === null ||
    now - apiKey.lastUsedAt.getTime() >= LAST_USED_REFRESH_MS
  ) {
    await prisma.apiKey.update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date(now) },
    });
  }

  return {
    ok: true,
    apiKeyId: apiKey.id,
    clientName: apiKey.name,
    tenantId: apiKey.tenantId,
    expiresAt: apiKey.expiresAt,
    rateLimit,
  };
}
