import { createHash, randomBytes } from "node:crypto";
import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/api/errors";
import { EMAIL_PATTERN } from "@/lib/api/constants";
import { checkRateLimit } from "@/lib/rate-limit";
import { hashPassword, verifyPassword } from "./password";

/** ส่วนที่ไม่แตะ cookie เพื่อให้ทดสอบได้ตรงๆ: สมัคร, ล็อกอิน, สร้าง/ตรวจ/ลบ session */

export const SESSION_DAYS = 7;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;
const LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60_000;

// hash หลอกไว้เทียบเมื่อไม่พบอีเมล เพื่อให้เวลาตอบใกล้เคียงกัน
const dummyHash = hashPassword("not-a-real-password");

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

function normalizeEmail(email: string) {
  const value = email.trim().toLowerCase();

  if (!EMAIL_PATTERN.test(value) || value.length > 254) {
    throw new ApiError(400, "อีเมลไม่ถูกต้อง");
  }

  return value;
}

export async function registerOwner(input: {
  companyName: string;
  name: string;
  email: string;
  password: string;
}) {
  const companyName = input.companyName.trim();
  const name = input.name.trim();
  const email = normalizeEmail(input.email);

  if (!companyName || companyName.length > 100) {
    throw new ApiError(400, "ชื่อบริษัทต้องยาว 1-100 ตัวอักษร");
  }

  if (!name || name.length > 100) {
    throw new ApiError(400, "ชื่อต้องยาว 1-100 ตัวอักษร");
  }

  if (input.password.length < 8 || input.password.length > 200) {
    throw new ApiError(400, "รหัสผ่านต้องยาว 8-200 ตัวอักษร");
  }

  const passwordHash = await hashPassword(input.password);

  try {
    return await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: companyName,
          code: `P${randomBytes(5).toString("hex").toUpperCase()}`,
        },
      });
      const user = await tx.user.create({
        data: { email, name, passwordHash, tenantId: tenant.id },
      });

      return { user, tenant };
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      throw new ApiError(409, "อีเมลนี้ถูกใช้สมัครแล้ว");
    }

    throw error;
  }
}

export async function authenticate(emailInput: string, password: string) {
  const email = emailInput.trim().toLowerCase();

  const limit = await checkRateLimit(
    `login:${email}`,
    LOGIN_ATTEMPTS,
    LOGIN_WINDOW_MS,
  );

  if (!limit.allowed) {
    throw new ApiError(
      429,
      `ลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอ ${Math.ceil(limit.retryAfterSeconds / 60)} นาที`,
    );
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const valid = await verifyPassword(
    password,
    user?.passwordHash ?? (await dummyHash),
  );

  if (!user || !valid) {
    throw new ApiError(401, "อีเมลหรือรหัสผ่านไม่ถูกต้อง");
  }

  return user;
}

export async function createSessionRecord(userId: string) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_MS);

  await prisma.session.create({
    data: { tokenHash: hashToken(token), userId, expiresAt },
  });

  return { token, expiresAt };
}

/** คืน user ของ session ที่ยังไม่หมดอายุ (ลบ session ที่หมดอายุทิ้ง) ไม่เช่นนั้นคืน null */
export async function findUserBySessionToken(token: string) {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });

  if (!session) return null;

  if (session.expiresAt <= new Date()) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  return session.user;
}

export async function deleteSessionByToken(token: string) {
  await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}
