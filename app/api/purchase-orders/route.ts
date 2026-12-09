import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { nextDocumentNumber } from "@/lib/api/document-number";
import { purchaseOrderInclude } from "@/lib/api/includes";
import { appendNote } from "@/lib/api/notes";
import {
  assertProductsUsable,
  parsePurchaseItems,
  requireActiveSupplier,
} from "@/lib/api/purchase-orders";
import {
  isNonEmptyString,
  isOptionalString,
  paginatedResponse,
  parseEnumParam,
  parseJsonBody,
  parsePagination,
  parseStringParam,
  toNullableTrimmed,
} from "@/lib/api/request";

const STATUSES = [
  "DRAFT",
  "ORDERED",
  "PARTIALLY_RECEIVED",
  "RECEIVED",
  "CANCELLED",
] as const;

export const POST = withAuth(
  {
    scope: "purchase-orders:write",
    errorMessage: "Failed to create purchase order",
  },
  async (request, auth) => {
    const { supplierId, items, note } = await parseJsonBody(request);

    if (!isNonEmptyString(supplierId) || !isOptionalString(note)) {
      throw new ApiError(400, "Invalid purchase order");
    }

    const parsed = parsePurchaseItems(items);

    const result = await prisma.$transaction(async (tx) => {
      const supplier = await requireActiveSupplier(
        tx,
        auth.tenantId,
        supplierId.trim(),
      );

      await assertProductsUsable(
        tx,
        auth.tenantId,
        parsed.items.map((item) => item.productId),
      );

      const order = await tx.purchaseOrder.create({
        data: {
          tenantId: auth.tenantId,
          orderNumber: await nextDocumentNumber(tx, auth.tenantId, "PO"),
          supplierId: supplier.id,
          status: "DRAFT",
          note: appendNote(
            toNullableTrimmed(note),
            auth.clientName,
            `สร้างใบสั่งซื้อ (DRAFT) ${parsed.items.length} รายการ ยอดรวม ${parsed.total.toString()}`,
          ),
          total: parsed.total,
          items: { create: parsed.items },
        },
        include: purchaseOrderInclude,
      });

      await writeAuditLog(tx, auth, request, {
        action: "PURCHASE_ORDER_CREATED",
        resourceType: "PurchaseOrder",
        resourceId: order.id,
        statusCode: 201,
      });

      return order;
    });

    return Response.json({ data: result }, { status: 201 });
  },
);

export const GET = withAuth(
  {
    scope: "purchase-orders:read",
    errorMessage: "Failed to fetch purchase orders",
  },
  async (request, auth) => {
    const pagination = parsePagination(request);
    const status = parseEnumParam(request, "status", STATUSES);
    const supplierId = parseStringParam(request, "supplierId");

    const where: Prisma.PurchaseOrderWhereInput = {
      tenantId: auth.tenantId,
      ...(status ? { status } : {}),
      ...(supplierId ? { supplierId } : {}),
    };

    const [orders, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: purchaseOrderInclude,
      }),
      prisma.purchaseOrder.count({ where }),
    ]);

    return paginatedResponse(orders, total, pagination);
  },
);
