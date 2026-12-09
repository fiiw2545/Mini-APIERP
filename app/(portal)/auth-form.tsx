"use client";

import Link from "next/link";
import { useActionState } from "react";
import { loginAction, signupAction, type FormState } from "./actions";

const input =
  "w-full rounded border border-zinc-300 px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const button =
  "w-full rounded bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    mode === "login" ? loginAction : signupAction,
    {},
  );

  return (
    <form action={action} className="mx-auto mt-16 max-w-sm space-y-3 p-6">
      <h1 className="text-xl font-semibold">
        {mode === "login" ? "เข้าสู่ระบบ" : "สมัครใช้งาน"}
      </h1>
      {mode === "signup" && (
        <>
          <input name="companyName" placeholder="ชื่อบริษัท" required className={input} />
          <input name="name" placeholder="ชื่อของคุณ" required className={input} />
        </>
      )}
      <input name="email" type="email" placeholder="อีเมล" required className={input} />
      <input
        name="password"
        type="password"
        placeholder="รหัสผ่าน (อย่างน้อย 8 ตัว)"
        required
        minLength={8}
        className={input}
      />
      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={button}>
        {pending ? "กำลังดำเนินการ..." : mode === "login" ? "เข้าสู่ระบบ" : "สมัคร"}
      </button>
      <p className="text-sm text-zinc-500">
        {mode === "login" ? (
          <>
            ยังไม่มีบัญชี? <Link href="/signup" className="underline">สมัครใช้งาน</Link>
          </>
        ) : (
          <>
            มีบัญชีแล้ว? <Link href="/login" className="underline">เข้าสู่ระบบ</Link>
          </>
        )}
      </p>
    </form>
  );
}
