import prisma from "@/lib/prisma";

/**
 * Fixed-window rate limiter ต่อ API key เก็บตัวนับใน Postgres (ตาราง RateLimitWindow)
 * จึงใช้ร่วมกันได้ทุก instance / serverless
 *
 * ทำงานด้วยคำสั่ง upsert เดียวที่ atomic และใช้เวลาของฐานข้อมูลเป็นหลัก
 * (ไม่ขึ้นกับนาฬิกาของแต่ละ instance) หนึ่งแถวต่อ key จึงไม่โตเรื่อยๆ
 * ราคาที่จ่าย: ทุก request มี write หนึ่งครั้ง
 */

export type RateLimitResult = {
  allowed: boolean;
  /** เพดานคำขอต่อ window */
  limit: number;
  /** จำนวนคำขอที่เหลือใน window นี้ */
  remaining: number;
  /** เวลา (epoch วินาที) ที่ window นี้จะรีเซ็ต */
  resetEpochSeconds: number;
  /** ต้องรอกี่วินาทีถึงจะลองใหม่ได้ (0 ถ้ายังไม่ถูกจำกัด) */
  retryAfterSeconds: number;
};

const DEFAULT_WINDOW_MS = 60_000;

/** เพดานเริ่มต้นอ่านจาก RATE_LIMIT_PER_MINUTE (ค่าเริ่มต้น 60) */
export function defaultRateLimit(): number {
  const configured = Number(process.env.RATE_LIMIT_PER_MINUTE);

  return Number.isInteger(configured) && configured > 0 ? configured : 60;
}

type WindowRow = {
  count: number;
  resetEpoch: number;
  secondsLeft: number;
};

export async function checkRateLimit(
  keyId: string,
  limit = defaultRateLimit(),
  windowMs = DEFAULT_WINDOW_MS,
): Promise<RateLimitResult> {
  const windowSeconds = windowMs / 1000;

  // ถ้า window เดิมหมดอายุ → เริ่มนับใหม่ที่ 1, ไม่เช่นนั้นบวกเพิ่มทีละ 1
  // (นับต่อแม้เกินเพดาน เพื่อให้ตอบ 429 ได้โดยไม่ต้องอ่านซ้ำ; ค่านับรีเซ็ตเมื่อ window หมด)
  const rows = await prisma.$queryRaw<WindowRow[]>`
    INSERT INTO "RateLimitWindow" ("keyId", "count", "resetAt")
    VALUES (
      ${keyId},
      1,
      (now() AT TIME ZONE 'UTC') + make_interval(secs => ${windowSeconds}::float8)
    )
    ON CONFLICT ("keyId") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitWindow"."resetAt" <= (now() AT TIME ZONE 'UTC') THEN 1
        ELSE "RateLimitWindow"."count" + 1
      END,
      "resetAt" = CASE
        WHEN "RateLimitWindow"."resetAt" <= (now() AT TIME ZONE 'UTC')
          THEN (now() AT TIME ZONE 'UTC') + make_interval(secs => ${windowSeconds}::float8)
        ELSE "RateLimitWindow"."resetAt"
      END
    RETURNING
      "count",
      EXTRACT(EPOCH FROM "resetAt")::float8 AS "resetEpoch",
      EXTRACT(EPOCH FROM ("resetAt" - (now() AT TIME ZONE 'UTC')))::float8 AS "secondsLeft"
  `;

  const { count, resetEpoch, secondsLeft } = rows[0];
  const resetEpochSeconds = Math.ceil(resetEpoch);

  if (count > limit) {
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetEpochSeconds,
      retryAfterSeconds: Math.max(1, Math.ceil(secondsLeft)),
    };
  }

  return {
    allowed: true,
    limit,
    remaining: limit - count,
    resetEpochSeconds,
    retryAfterSeconds: 0,
  };
}

/** header มาตรฐานสำหรับบอก client ถึงโควตาที่เหลือ */
export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(result.resetEpochSeconds),
  };

  if (!result.allowed) {
    headers["Retry-After"] = String(result.retryAfterSeconds);
  }

  return headers;
}
