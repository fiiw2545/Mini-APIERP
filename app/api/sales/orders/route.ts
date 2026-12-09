import { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { syncLowStockAlerts } from "@/lib/api/low-stock";
import { SALES_MONEY_INTEGER_DIGITS } from "@/lib/api/constants";
import { nextDocumentNumber } from "@/lib/api/document-number";
import { salesOrderInclude } from "@/lib/api/includes";
import { appendNote } from "@/lib/api/notes";
import {
  fitsMoney,
  isNonEmptyString,
  isOptionalString,
  isPositiveInt,
  paginatedResponse,
  parseEnumParam,
  parseJsonBody,
  parsePagination,
  toNullableTrimmed,
} from "@/lib/api/request";

export const POST = withAuth(
  { scope: "sales:write", errorMessage: "Failed to create sale" },
  async (request, auth) => {
    const { items, note } = await parseJsonBody(request);

    if (
      !Array.isArray(items) ||
      items.length === 0 ||
      !isOptionalString(note) ||
      !items.every(
        (item) =>
          typeof item === "object" &&
          item !== null &&
          isNonEmptyString(item.productId) &&
          isPositiveInt(item.quantity),
      )
    ) {
      throw new ApiError(400, "Invalid sale order");
    }

    // เรียงตาม productId เพื่อให้ทุก transaction ล็อกแถวสินค้าในลำดับเดียวกัน
    // ป้องกัน deadlock เมื่อมี 2 order ที่มีสินค้าชุดเดียวกันแต่ส่งมาคนละลำดับ
    const saleItems = (
      items as Array<{ productId: string; quantity: number }>
    )
      .map((item) => ({
        productId: item.productId.trim(),
        quantity: item.quantity,
      }))
      .sort((a, b) => a.productId.localeCompare(b.productId));

    if (
      new Set(saleItems.map((item) => item.productId)).size !== saleItems.length
    ) {
      throw new ApiError(400, "Each product can appear only once in the order");
    }

    const result = await prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({
        where: {
          id: { in: saleItems.map((item) => item.productId) },
          tenantId: auth.tenantId,
        },
      });
      const productById = new Map(products.map((p) => [p.id, p]));

      if (products.length !== saleItems.length) {
        throw new ApiError(404, "One or more products were not found");
      }

      const inactive = products.find((product) => !product.isActive);

      if (inactive) {
        throw new ApiError(409, `Product ${inactive.sku} is inactive`);
      }

      let total = new Prisma.Decimal(0);

      for (const requested of saleItems) {
        const product = productById.get(requested.productId)!;
        total = total.plus(product.price.mul(requested.quantity));
      }

      if (!fitsMoney(total, SALES_MONEY_INTEGER_DIGITS)) {
        throw new ApiError(400, "Order total is too large");
      }

      const order = await tx.salesOrder.create({
        data: {
          tenantId: auth.tenantId,
          orderNumber: await nextDocumentNumber(tx, auth.tenantId, "SO"),
          total,
          note: toNullableTrimmed(note),
        },
      });

      const createdItems = [];

      for (const requested of saleItems) {
        const product = productById.get(requested.productId)!;

        // ตัดสต็อกแบบมีเงื่อนไขในคำสั่งเดียว (atomic) กันขายเกินสต็อก
        const stockUpdate = await tx.product.updateMany({
          where: {
            id: product.id,
            tenantId: auth.tenantId,
            stock: { gte: requested.quantity },
          },
          data: {
            stock: { decrement: requested.quantity },
          },
        });

        if (stockUpdate.count !== 1) {
          throw new ApiError(409, `Insufficient stock for ${product.sku}`);
        }

        const saleItem = await tx.salesItem.create({
          data: {
            orderId: order.id,
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            quantity: requested.quantity,
            unitPrice: product.price,
            lineTotal: product.price.mul(requested.quantity),
          },
        });

        await tx.stockMovement.create({
          data: {
            tenantId: auth.tenantId,
            productId: product.id,
            type: "SALE",
            quantity: requested.quantity,
            note: `Sale ${order.orderNumber}`,
            salesOrderId: order.id,
          },
        });

        createdItems.push(saleItem);
      }

      const logged = await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          note: appendNote(
            order.note,
            auth.clientName,
            `สร้างใบขาย ${createdItems.length} รายการ ยอดรวม ${total.toString()} และตัดสต็อกแล้ว`,
          ),
        },
      });

      await syncLowStockAlerts(tx, auth.tenantId, saleItems.map((item) => item.productId));
      await writeAuditLog(tx, auth, request, {
        action: "SALES_ORDER_CREATED",
        resourceType: "SalesOrder",
        resourceId: order.id,
        statusCode: 201,
      });

      return { ...logged, items: createdItems };
    });

    return Response.json({ data: result }, { status: 201 });
  },
);

export const GET = withAuth(
  { scope: "sales:read", errorMessage: "Failed to fetch sales orders" },
  async (request, auth) => {
    const pagination = parsePagination(request);
    const status = parseEnumParam(request, "status", [
      "COMPLETED",
      "CANCELLED",
    ] as const);

    const where: Prisma.SalesOrderWhereInput = {
      tenantId: auth.tenantId,
      ...(status ? { status } : {}),
    };

    const [orders, total] = await Promise.all([
      prisma.salesOrder.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: salesOrderInclude,
      }),
      prisma.salesOrder.count({ where }),
    ]);

    return paginatedResponse(orders, total, pagination);
  },
);
