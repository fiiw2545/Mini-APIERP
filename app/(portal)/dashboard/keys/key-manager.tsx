"use client";

import { useActionState } from "react";
import {
  createKeyAction,
  revokeKeyAction,
  rotateKeyAction,
  type FormState,
} from "../../actions";

export type KeyRow = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  status: "active" | "rotating" | "expired" | "revoked";
  expiresAt: string | null;
  daysLeft: number | null;
  lastUsedAt: string | null;
};

const STATUS_LABEL = {
  active: "ใช้งานอยู่",
  rotating: "ถูกหมุนแล้ว (รอหมดอายุ)",
  expired: "หมดอายุ",
  revoked: "ยกเลิกแล้ว",
} as const;

const field =
  "rounded border border-zinc-300 px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const btn = "rounded border border-zinc-400 px-2 py-1 text-xs";

function RawKey({ state }: { state: FormState }) {
  if (state.error)
    return (
      <p role="alert" className="text-sm text-red-600">
        {state.error}
      </p>
    );
  if (!state.message) return null;

  return (
    <div className="rounded border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
      <p>{state.message}</p>
      {state.rawKey && (
        <code className="mt-2 block break-all rounded bg-white p-2 select-all">
          {state.rawKey}
        </code>
      )}
    </div>
  );
}

export function KeyManager({
  rows,
  scopes,
  defaultDays,
  warningDays,
}: {
  rows: KeyRow[];
  scopes: string[];
  defaultDays: number;
  warningDays: number;
}) {
  const [createState, createAction, creating] = useActionState<FormState, FormData>(createKeyAction, {});
  const [rotateState, rotateAction] = useActionState<FormState, FormData>(rotateKeyAction, {});
  const [revokeState, revokeAction] = useActionState<FormState, FormData>(revokeKeyAction, {});

  return (
    <div className="space-y-8">
      <section>
        <h1 className="mb-3 text-xl font-semibold">สร้าง API key</h1>
        <form action={createAction} className="space-y-3">
          <div className="flex flex-wrap gap-3">
            <input name="name" placeholder="ชื่อ key เช่น เว็บร้านค้า" required className={field} />
            <label className="flex items-center gap-2 text-sm">
              อายุ (วัน)
              <input name="days" type="number" min={1} max={3650} defaultValue={defaultDays} className={`${field} w-24`} />
            </label>
          </div>
          <fieldset className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">
            <legend className="mb-1 text-zinc-500">สิทธิ์ (scope)</legend>
            {scopes.map((scope) => (
              <label key={scope} className="flex items-center gap-2">
                <input type="checkbox" name="scopes" value={scope} />
                {scope}
              </label>
            ))}
          </fieldset>
          <button type="submit" disabled={creating} className="rounded bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
            {creating ? "กำลังสร้าง..." : "สร้าง key"}
          </button>
        </form>
        <div className="mt-3"><RawKey state={createState} /></div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">key ของคุณ</h2>
        <RawKey state={rotateState} />
        <RawKey state={revokeState} />
        {rows.length === 0 ? (
          <p className="text-sm text-zinc-500">ยังไม่มี key</p>
        ) : (
          <ul className="space-y-3">
            {rows.map((row) => {
              const canAct = row.status === "active";

              return (
                <li key={row.id} className="rounded border border-zinc-200 p-3 text-sm dark:border-zinc-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{row.name}</strong>
                    <code className="text-zinc-500">{row.prefix}…</code>
                    <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">
                      {STATUS_LABEL[row.status]}
                    </span>
                    {canAct && row.daysLeft !== null && row.daysLeft <= warningDays && (
                      <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">
                        ใกล้หมดอายุ: เหลือ {row.daysLeft} วัน
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-zinc-500">
                    หมดอายุ {row.expiresAt ? new Date(row.expiresAt).toLocaleDateString("th-TH") : "ไม่หมดอายุ"}
                    {row.daysLeft !== null && ` (เหลือ ${row.daysLeft} วัน)`} · ใช้ล่าสุด{" "}
                    {row.lastUsedAt ? new Date(row.lastUsedAt).toLocaleString("th-TH") : "ยังไม่เคยใช้"}
                  </p>
                  <p className="mt-1 break-words text-xs text-zinc-500">{row.scopes.join(", ")}</p>
                  {canAct && (
                    <div className="mt-2 flex flex-wrap gap-3">
                      <form action={rotateAction} className="flex items-center gap-2">
                        <input type="hidden" name="keyId" value={row.id} />
                        <label className="text-xs">
                          key เก่าใช้ได้อีก (ชม.)
                          <input name="graceHours" type="number" min={0} max={720} defaultValue={24} className={`${field} ml-1 w-16`} />
                        </label>
                        <button type="submit" className={btn}>หมุน key</button>
                      </form>
                      <form action={revokeAction}>
                        <input type="hidden" name="keyId" value={row.id} />
                        <button type="submit" className={`${btn} text-red-700`}>ยกเลิก</button>
                      </form>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
