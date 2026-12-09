import { Suspense } from "react";
import prisma from "@/lib/prisma";
import type { ApiKey } from "@/app/generated/prisma/client";
import { requireUser } from "@/lib/portal/session";
import { ALL_SCOPES } from "@/lib/auth/scopes";
import { DEFAULT_KEY_DAYS } from "@/lib/auth/key-service";
import { EXPIRY_WARNING_DAYS } from "@/lib/auth/api-key";
import { KeyManager, type KeyRow } from "./key-manager";

export const metadata = { title: "API key | Mini ERP API" };

export default function KeysPage() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">กำลังโหลด...</p>}>
      <KeysContent />
    </Suspense>
  );
}

async function KeysContent() {
  const user = await requireUser();
  const keys = await prisma.apiKey.findMany({
    where: { tenantId: user.tenantId },
    orderBy: { createdAt: "desc" },
  });
  const rows = toRows(keys);

  return (
    <KeyManager
      rows={rows}
      scopes={[...ALL_SCOPES]}
      defaultDays={DEFAULT_KEY_DAYS}
      warningDays={EXPIRY_WARNING_DAYS}
    />
  );
}

function toRows(keys: ApiKey[]): KeyRow[] {
  const now = Date.now();

  return keys.map((key) => {
    const expired = key.expiresAt !== null && key.expiresAt.getTime() <= now;
    const status = !key.isActive
      ? "revoked"
      : expired
        ? "expired"
        : key.rotatedAt
          ? "rotating"
          : "active";

    return {
      id: key.id,
      name: key.name,
      prefix: key.keyPrefix,
      scopes: key.scopes,
      status,
      expiresAt: key.expiresAt?.toISOString() ?? null,
      daysLeft:
        key.expiresAt === null
          ? null
          : Math.max(0, Math.ceil((key.expiresAt.getTime() - now) / 86_400_000)),
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    };
  });
}
