import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import {
  paginatedResponse,
  parseEnumParam,
  parsePagination,
} from "@/lib/api/request";

/** รายการแจ้งเตือนสินค้าใกล้หมดของ tenant ตัวเอง: ?status=open (ค่าเริ่มต้น) | acknowledged | all */
export const GET = withAuth(
  { scope: "alerts:read", errorMessage: "Failed to fetch low stock alerts" },
  async (request, auth) => {
    const pagination = parsePagination(request);
    const status =
      parseEnumParam(request, "status", ["open", "acknowledged", "all"] as const) ??
      "open";

    const where: Prisma.LowStockAlertWhereInput = {
      tenantId: auth.tenantId,
      ...(status === "open" ? { acknowledgedAt: null } : {}),
      ...(status === "acknowledged" ? { acknowledgedAt: { not: null } } : {}),
    };

    const [alerts, total] = await Promise.all([
      prisma.lowStockAlert.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: {
          product: { select: { id: true, sku: true, name: true, stock: true } },
        },
      }),
      prisma.lowStockAlert.count({ where }),
    ]);

    return paginatedResponse(alerts, total, pagination);
  },
);
