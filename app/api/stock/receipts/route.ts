import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { syncLowStockAlerts } from "@/lib/api/low-stock";
import { MAX_INT } from "@/lib/api/constants";
import {
  isNonEmptyString,
  isOptionalString,
  isPositiveInt,
  parseJsonBody,
  toNullableTrimmed,
} from "@/lib/api/request";

export const POST = withAuth(
  {
    scope: "receipts:write",
    errorMessage: "Failed to receive stock",
  },
  async (request, auth) => {
    const { productId, quantity, note } = await parseJsonBody(request);

    if (
      !isNonEmptyString(productId) ||
      !isPositiveInt(quantity) ||
      quantity > MAX_INT ||
      !isOptionalString(note)
    ) {
      throw new ApiError(400, "Invalid receipt data");
    }

    const id = productId.trim();

    const result = await prisma.$transaction(async (tx) => {
      // กรองด้วย tenantId: สินค้าของ tenant อื่นจะถูกมองว่าไม่พบ
      const updated = await tx.product.updateMany({
        where: { id, tenantId: auth.tenantId },
        data: { stock: { increment: quantity } },
      });

      if (updated.count !== 1) {
        throw new ApiError(404, "Product not found");
      }

      const movement = await tx.stockMovement.create({
        data: {
          tenantId: auth.tenantId,
          productId: id,
          type: "RECEIPT",
          quantity,
          note: toNullableTrimmed(note),
        },
      });

      await syncLowStockAlerts(tx, auth.tenantId, [id]);
      await writeAuditLog(tx, auth, request, {
        action: "STOCK_RECEIPT_RECORDED",
        resourceType: "Product",
        resourceId: id,
        statusCode: 201,
      });

      const product = await tx.product.findUniqueOrThrow({ where: { id } });

      return { product, movement };
    });

    return Response.json({ data: result }, { status: 201 });
  },
);
