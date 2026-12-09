import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { syncLowStockAlerts } from "@/lib/api/low-stock";
import { MAX_INT } from "@/lib/api/constants";
import { isNonEmptyString, parseJsonBody } from "@/lib/api/request";

/**
 * ปรับยอดสต็อกหลังตรวจนับ ต้องระบุเหตุผล (note) และส่งอย่างใดอย่างหนึ่ง:
 *  - delta:    ผลต่างแบบมีเครื่องหมาย เช่น -3 หรือ 5
 *  - newStock: ยอดที่นับได้จริง ระบบคำนวณผลต่างให้
 * บันทึกเป็น StockMovement ประเภท ADJUSTMENT (quantity ติดลบได้)
 */
export const POST = withAuth(
  {
    scope: "stock:adjust",
    errorMessage: "Failed to adjust stock",
  },
  async (request, auth) => {
    const { productId, delta, newStock, note } = await parseJsonBody(request);

    const hasDelta = delta !== undefined;
    const hasNewStock = newStock !== undefined;

    if (
      !isNonEmptyString(productId) ||
      !isNonEmptyString(note) ||
      hasDelta === hasNewStock ||
      (hasDelta && (typeof delta !== "number" || !Number.isInteger(delta))) ||
      (hasNewStock &&
        (typeof newStock !== "number" ||
          !Number.isInteger(newStock) ||
          newStock < 0 ||
          newStock > MAX_INT))
    ) {
      throw new ApiError(
        400,
        "Provide productId, a non-empty note, and exactly one of: delta (integer) or newStock (integer >= 0)",
      );
    }

    const id = productId.trim();

    const result = await prisma.$transaction(async (tx) => {
      // ล็อกแถวสินค้าเพื่อให้คำนวณผลต่างจากยอดล่าสุดจริง
      const rows = await tx.$queryRaw<{ stock: number }[]>`
        SELECT "stock" FROM "Product"
        WHERE "id" = ${id} AND "tenantId" = ${auth.tenantId}
        FOR UPDATE
      `;

      if (rows.length === 0) {
        throw new ApiError(404, "Product not found");
      }

      const current = rows[0].stock;
      const change = hasDelta ? (delta as number) : (newStock as number) - current;
      const resulting = current + change;

      if (change === 0) {
        throw new ApiError(400, "Adjustment would not change the stock");
      }

      if (resulting < 0) {
        throw new ApiError(409, "Adjustment would make stock negative");
      }

      if (resulting > MAX_INT) {
        throw new ApiError(400, "Resulting stock is too large");
      }

      const product = await tx.product.update({
        where: { id },
        data: { stock: resulting },
      });

      const movement = await tx.stockMovement.create({
        data: {
          tenantId: auth.tenantId,
          productId: id,
          type: "ADJUSTMENT",
          quantity: change,
          note: note.trim(),
        },
      });

      await syncLowStockAlerts(tx, auth.tenantId, [id]);
      await writeAuditLog(tx, auth, request, {
        action: "STOCK_ADJUSTED",
        resourceType: "Product",
        resourceId: id,
        statusCode: 201,
      });

      return { product, movement, previousStock: current };
    });

    return Response.json({ data: result }, { status: 201 });
  },
);
