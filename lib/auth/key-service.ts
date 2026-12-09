import { randomBytes } from "node:crypto";
import type { Prisma } from "../../app/generated/prisma/client";
import { ApiError } from "../api/errors";
import { hashApiKey } from "./api-key";
import { isKnownScope } from "./scopes";

/** ผู้ทำรายการ (ใช้เขียน audit log): สคริปต์ผู้ดูแล หรือผู้ใช้ portal */
export type KeyActor = {
  clientName: string;
  method: string;
  path: string;
};

export const DEFAULT_KEY_DAYS = 90;
export const DEFAULT_GRACE_HOURS = 24;

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

function audit(
  tx: Prisma.TransactionClient,
  tenantId: string,
  actor: KeyActor,
  action: string,
  keyId: string,
  statusCode: number,
) {
  return tx.auditLog.create({
    data: {
      tenantId,
      apiKeyId: null,
      clientName: actor.clientName,
      action,
      resourceType: "ApiKey",
      resourceId: keyId,
      method: actor.method,
      path: actor.path,
      statusCode,
    },
  });
}

/** ตรวจและทำความสะอาดรายการ scope: ต้องไม่ว่างและรู้จักทุกตัว */
export function normalizeScopes(scopes: string[]) {
  const unique = [...new Set(scopes.map((s) => s.trim()).filter(Boolean))];

  if (unique.length === 0) {
    throw new ApiError(400, "At least one scope is required");
  }

  const unknown = unique.filter((s) => !isKnownScope(s));

  if (unknown.length > 0) {
    throw new ApiError(400, `Unknown scope: ${unknown.join(", ")}`);
  }

  return unique;
}

export type CreateKeyInput = {
  tenantId: string;
  name: string;
  scopes: string[];
  expiresInDays?: number;
  actor: KeyActor;
  rotatedFromId?: string;
};

/** สร้าง key ใหม่ คืน rawKey ที่แสดงได้ครั้งเดียว (ในฐานเก็บเฉพาะ hash) */
export async function createApiKey(
  tx: Prisma.TransactionClient,
  input: CreateKeyInput,
) {
  const days = input.expiresInDays ?? DEFAULT_KEY_DAYS;

  if (!Number.isInteger(days) || days < 1 || days > 3650) {
    throw new ApiError(400, "Expiration days must be an integer from 1 to 3650");
  }

  const name = input.name.trim();

  if (!name || name.length > 100) {
    throw new ApiError(400, "Key name must be 1-100 characters");
  }

  const scopes = normalizeScopes(input.scopes);
  const rawKey = `erp_dev_${randomBytes(32).toString("hex")}`;

  const apiKey = await tx.apiKey.create({
    data: {
      tenantId: input.tenantId,
      name,
      keyPrefix: rawKey.slice(0, 16),
      keyHash: hashApiKey(rawKey),
      scopes,
      expiresAt: new Date(Date.now() + days * DAY_MS),
      rotatedFromId: input.rotatedFromId ?? null,
    },
  });

  await audit(
    tx,
    input.tenantId,
    input.actor,
    input.rotatedFromId ? "API_KEY_ROTATED_IN" : "API_KEY_CREATED",
    apiKey.id,
    201,
  );

  return { apiKey, rawKey };
}

export type RotateKeyInput = {
  tenantId: string;
  keyId: string;
  /** key เก่ายังใช้ได้อีกกี่ชั่วโมง (0 = ตัดทันที) */
  graceHours?: number;
  actor: KeyActor;
};

/**
 * หมุน key: สร้าง key ใหม่ (ชื่อ/scope เดิม อายุเต็ม 90 วันนับจากวันนี้)
 * แล้วลดอายุ key เก่าเหลือ graceHours ชั่วโมง
 * ใช้ updateMany แบบมีเงื่อนไข จึงหมุน key เดียวกันซ้ำพร้อมกันไม่ได้
 */
export async function rotateApiKey(
  tx: Prisma.TransactionClient,
  input: RotateKeyInput,
) {
  const grace = input.graceHours ?? DEFAULT_GRACE_HOURS;

  if (!Number.isFinite(grace) || grace < 0 || grace > 24 * 30) {
    throw new ApiError(400, "graceHours must be between 0 and 720");
  }

  const now = new Date();
  const graceEnd = new Date(now.getTime() + grace * HOUR_MS);

  const old = await tx.apiKey.findFirst({
    where: { id: input.keyId, tenantId: input.tenantId },
  });

  if (!old) {
    throw new ApiError(404, "API key not found");
  }

  const claimed = await tx.apiKey.updateMany({
    where: {
      id: old.id,
      tenantId: input.tenantId,
      isActive: true,
      rotatedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    data: {
      rotatedAt: now,
      expiresAt:
        old.expiresAt && old.expiresAt < graceEnd ? old.expiresAt : graceEnd,
    },
  });

  if (claimed.count !== 1) {
    throw new ApiError(409, "API key is revoked, expired or already rotated");
  }

  await audit(tx, input.tenantId, input.actor, "API_KEY_ROTATED_OUT", old.id, 200);

  return createApiKey(tx, {
    tenantId: input.tenantId,
    name: old.name,
    scopes: old.scopes,
    expiresInDays: DEFAULT_KEY_DAYS,
    actor: input.actor,
    rotatedFromId: old.id,
  });
}

export async function revokeApiKey(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; keyId: string; actor: KeyActor },
) {
  const result = await tx.apiKey.updateMany({
    where: { id: input.keyId, tenantId: input.tenantId, isActive: true },
    data: { isActive: false },
  });

  if (result.count !== 1) {
    const exists = await tx.apiKey.findFirst({
      where: { id: input.keyId, tenantId: input.tenantId },
      select: { id: true },
    });

    throw exists
      ? new ApiError(409, "API key is already revoked")
      : new ApiError(404, "API key not found");
  }

  await audit(tx, input.tenantId, input.actor, "API_KEY_REVOKED", input.keyId, 200);
}
