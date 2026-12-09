import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { productSummarySelect } from "@/lib/api/includes";
import {
  paginatedResponse,
  parseDateParam,
  parseEnumParam,
  parsePagination,
  parseStringParam,
} from "@/lib/api/request";

const TYPES = ["RECEIPT", "SALE", "ADJUSTMENT", "RETURN"] as const;

/** ประวัติการเคลื่อนไหวสต็อก: ?productId=&type=&from=&to=&page=&limit= */
export const GET = withAuth(
  { scope: "stock:read", errorMessage: "Failed to fetch stock movements" },
  async (request, auth) => {
    const pagination = parsePagination(request);
    const productId = parseStringParam(request, "productId");
    const type = parseEnumParam(request, "type", TYPES);
    const from = parseDateParam(request, "from");
    const to = parseDateParam(request, "to");

    const where: Prisma.StockMovementWhereInput = {
      tenantId: auth.tenantId,
      ...(productId ? { productId } : {}),
      ...(type ? { type } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
    };

    const [movements, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: { product: { select: productSummarySelect } },
      }),
      prisma.stockMovement.count({ where }),
    ]);

    return paginatedResponse(movements, total, pagination);
  },
);
