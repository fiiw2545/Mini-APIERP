"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/api/errors";
import {
  createApiKey,
  DEFAULT_GRACE_HOURS,
  DEFAULT_KEY_DAYS,
  revokeApiKey,
  rotateApiKey,
  type KeyActor,
} from "@/lib/auth/key-service";
import { authenticate, registerOwner } from "@/lib/portal/auth-service";
import { endSession, requireUser, startSession } from "@/lib/portal/session";

export type FormState = {
  error?: string;
  message?: string;
  /** key จริงที่แสดงได้ครั้งเดียว */
  rawKey?: string;
};

const str = (formData: FormData, name: string) =>
  String(formData.get(name) ?? "");

function toFormError(error: unknown): FormState {
  if (error instanceof ApiError) return { error: error.message };

  console.error(error);
  return { error: "เกิดข้อผิดพลาดที่ไม่คาดคิด กรุณาลองใหม่" };
}

const actorFor = (user: { email: string }): KeyActor => ({
  clientName: `portal:${user.email}`,
  method: "PORTAL",
  path: "/dashboard/keys",
});

export async function signupAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const { user } = await registerOwner({
      companyName: str(formData, "companyName"),
      name: str(formData, "name"),
      email: str(formData, "email"),
      password: str(formData, "password"),
    });
    await startSession(user.id);
  } catch (error) {
    return toFormError(error);
  }

  redirect("/dashboard/keys");
}

export async function loginAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  try {
    const user = await authenticate(str(formData, "email"), str(formData, "password"));
    await startSession(user.id);
  } catch (error) {
    return toFormError(error);
  }

  redirect("/dashboard/keys");
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}

export async function createKeyAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();

  try {
    const days = Number(str(formData, "days") || DEFAULT_KEY_DAYS);
    const { rawKey } = await prisma.$transaction((tx) =>
      createApiKey(tx, {
        tenantId: user.tenantId,
        name: str(formData, "name"),
        scopes: formData.getAll("scopes").map(String),
        expiresInDays: days,
        actor: actorFor(user),
      }),
    );

    revalidatePath("/dashboard/keys");
    return { rawKey, message: "สร้าง key แล้ว คัดลอกเก็บไว้ตอนนี้ จะไม่แสดงอีก" };
  } catch (error) {
    return toFormError(error);
  }
}

export async function rotateKeyAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();

  try {
    const grace = Number(str(formData, "graceHours") || DEFAULT_GRACE_HOURS);
    const { rawKey } = await prisma.$transaction((tx) =>
      rotateApiKey(tx, {
        tenantId: user.tenantId,
        keyId: str(formData, "keyId"),
        graceHours: grace,
        actor: actorFor(user),
      }),
    );

    revalidatePath("/dashboard/keys");
    return {
      rawKey,
      message: `หมุน key แล้ว key เก่าใช้ได้อีก ${grace} ชั่วโมง นำ key ใหม่ไปใส่ในเว็บที่ใช้งาน`,
    };
  } catch (error) {
    return toFormError(error);
  }
}

export async function revokeKeyAction(
  _state: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();

  try {
    await prisma.$transaction((tx) =>
      revokeApiKey(tx, {
        tenantId: user.tenantId,
        keyId: str(formData, "keyId"),
        actor: actorFor(user),
      }),
    );

    revalidatePath("/dashboard/keys");
    return { message: "ยกเลิก key แล้ว" };
  } catch (error) {
    return toFormError(error);
  }
}

export async function acknowledgeAlertAction(formData: FormData) {
  const user = await requireUser();

  await prisma.lowStockAlert.updateMany({
    where: {
      id: str(formData, "alertId"),
      tenantId: user.tenantId,
      acknowledgedAt: null,
    },
    data: { acknowledgedAt: new Date() },
  });

  revalidatePath("/dashboard/alerts");
}
