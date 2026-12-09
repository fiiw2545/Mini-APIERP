import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  createSessionRecord,
  deleteSessionByToken,
  findUserBySessionToken,
} from "./auth-service";

const COOKIE = "session";

export async function startSession(userId: string) {
  const { token, expiresAt } = await createSessionRecord(userId);

  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;

  if (token) await deleteSessionByToken(token);

  store.delete(COOKIE);
}

/** ผู้ใช้ที่ล็อกอินอยู่ หรือ null เรียกได้เฉพาะภายใต้ <Suspense> / Server Action */
export async function getCurrentUser() {
  const token = (await cookies()).get(COOKIE)?.value;

  return token ? findUserBySessionToken(token) : null;
}

/** ทุกหน้า dashboard และทุก Server Action ต้องเรียกตัวนี้เอง ห้ามเชื่อ tenantId จากฟอร์ม */
export async function requireUser() {
  const user = await getCurrentUser();

  if (!user) redirect("/login");

  return user;
}
