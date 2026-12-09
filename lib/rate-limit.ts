/**
 * Fixed-window rate limiter แบบ in-memory ต่อ API key
 *
 * ข้อจำกัด: ตัวนับอยู่ใน memory ของโปรเซสเดียว จึงเหมาะกับการรันเครื่องเดียว/dev
 * ถ้า deploy หลาย instance หรือ serverless ให้ย้ายตัวนับไปที่ Redis/Postgres
 * โดยคง signature ของ checkRateLimit ไว้ (ที่เรียกใช้มีที่เดียวคือ lib/auth/api-key.ts)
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

type RateLimitWindow = {
  count: number;
  resetAt: number;
};

const DEFAULT_WINDOW_MS = 60_000;
const windows = new Map<string, RateLimitWindow>();
let lastSweepAt = 0;

/** เพดานเริ่มต้นอ่านจาก RATE_LIMIT_PER_MINUTE (ค่าเริ่มต้น 60) */
export function defaultRateLimit(): number {
  const configured = Number(process.env.RATE_LIMIT_PER_MINUTE);

  return Number.isInteger(configured) && configured > 0 ? configured : 60;
}

/** ลบ window ที่หมดอายุแล้ว ไม่ให้ Map โตไม่จำกัด (ทำไม่เกินหนึ่งครั้งต่อ window) */
function sweepExpired(now: number, windowMs: number) {
  if (now - lastSweepAt < windowMs) {
    return;
  }

  lastSweepAt = now;

  for (const [key, value] of windows) {
    if (now >= value.resetAt) {
      windows.delete(key);
    }
  }
}

export function checkRateLimit(
  keyId: string,
  limit = defaultRateLimit(),
  windowMs = DEFAULT_WINDOW_MS,
): RateLimitResult {
  const now = Date.now();

  sweepExpired(now, windowMs);

  let current = windows.get(keyId);

  if (!current || now >= current.resetAt) {
    current = { count: 0, resetAt: now + windowMs };
    windows.set(keyId, current);
  }

  const resetEpochSeconds = Math.ceil(current.resetAt / 1000);

  if (current.count >= limit) {
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetEpochSeconds,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }

  current.count += 1;

  return {
    allowed: true,
    limit,
    remaining: limit - current.count,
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
