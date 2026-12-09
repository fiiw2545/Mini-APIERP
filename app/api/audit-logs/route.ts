import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import {
  paginatedResponse,
  parseDateParam,
  parsePagination,
  parseStringParam,
} from "@/lib/api/request";

/** ดู audit log ของ tenant ตัวเอง: ?action=&resourceType=&resourceId=&apiKeyId=&from=&to= */
export const GET = withAuth(
  { scope: "audit:read", errorMessage: "Failed to fetch audit logs" },
  async (request, auth) => {
    const pagination = parsePagination(request);
    const action = parseStringParam(request, "action");
    const resourceType = parseStringParam(request, "resourceType");
    const resourceId = parseStringParam(request, "resourceId");
    const apiKeyId = parseStringParam(request, "apiKeyId");
    const from = parseDateParam(request, "from");
    const to = parseDateParam(request, "to");

    const where: Prisma.AuditLogWhereInput = {
      tenantId: auth.tenantId,
      ...(action ? { action } : {}),
      ...(resourceType ? { resourceType } : {}),
      ...(resourceId ? { resourceId } : {}),
      ...(apiKeyId ? { apiKeyId } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
    };

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return paginatedResponse(logs, total, pagination);
  },
);
