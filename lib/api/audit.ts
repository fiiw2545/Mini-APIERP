import type { Prisma } from "@/app/generated/prisma/client";
import type { ApiKeyAuth } from "@/lib/auth/api-key";

type AuditEntry = {
  action: string;
  resourceType: string;
  resourceId: string | null;
  statusCode: number;
};

/** บันทึก audit log ภายใน transaction เดียวกับการเปลี่ยนแปลงข้อมูล */
export function writeAuditLog(
  tx: Prisma.TransactionClient,
  auth: ApiKeyAuth,
  request: Request,
  entry: AuditEntry,
) {
  return tx.auditLog.create({
    data: {
      tenantId: auth.tenantId,
      apiKeyId: auth.apiKeyId,
      clientName: auth.clientName,
      method: request.method,
      path: new URL(request.url).pathname,
      ...entry,
    },
  });
}
