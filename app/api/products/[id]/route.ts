import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { syncLowStockAlerts } from "@/lib/api/low-stock";
import { PRICE_INTEGER_DIGITS } from "@/lib/api/constants";
import {
  isNonEmptyString,
  parseJsonBody,
  parseMoney,
} from "@/lib/api/request";

export const GET = withAuth<{ id: string }>(
  { scope: "products:read", errorMessage: "Failed to fetch product" },
  async (_request, auth, { params }) => {
    const { id } = await params;

    const product = await prisma.product.findFirst({
      where: { id, tenantId: auth.tenantId },
    });

    if (!product) {
      throw new ApiError(404, "Product not found");
    }

    return Response.json({ data: product });
  },
);

/**
 * แก้ไขข้อมูลสินค้า: name, price, reorderLevel, isActive
 * (จำนวนสต็อกแก้ผ่าน /api/stock/* เท่านั้น เพื่อให้มี movement ทุกครั้ง)
 */
export const PATCH = withAuth<{ id: string }>(
  {
    scope: "products:write",
    errorMessage: "Failed to update product",
  },
  async (request, auth, { params }) => {
    const { id } = await params;
    const body = await parseJsonBody(request);
    const data: Prisma.ProductUpdateManyMutationInput = {};

    if ("name" in body) {
      if (!isNonEmptyString(body.name)) {
        throw new ApiError(400, "name must be a non-empty string");
      }
      data.name = body.name.trim();
    }

    if ("price" in body) {
      const price = parseMoney(body.price, PRICE_INTEGER_DIGITS);

      if (price === null) {
        throw new ApiError(
          400,
          "price must be >= 0 with at most 2 decimals and 8 integer digits",
        );
      }
      data.price = price;
    }

    if ("reorderLevel" in body) {
      if (
        typeof body.reorderLevel !== "number" ||
        !Number.isInteger(body.reorderLevel) ||
        body.reorderLevel < 0
      ) {
        throw new ApiError(400, "reorderLevel must be an integer >= 0");
      }
      data.reorderLevel = body.reorderLevel;
    }

    if ("isActive" in body) {
      if (typeof body.isActive !== "boolean") {
        throw new ApiError(400, "isActive must be a boolean");
      }
      data.isActive = body.isActive;
    }

    if (Object.keys(data).length === 0) {
      throw new ApiError(
        400,
        "Provide at least one of: name, price, reorderLevel, isActive",
      );
    }

    const product = await prisma.$transaction(async (tx) => {
      const result = await tx.product.updateMany({
        where: { id, tenantId: auth.tenantId },
        data,
      });

      if (result.count !== 1) {
        throw new ApiError(404, "Product not found");
      }

      await syncLowStockAlerts(tx, auth.tenantId, [id]);
      await writeAuditLog(tx, auth, request, {
        action: "PRODUCT_UPDATED",
        resourceType: "Product",
        resourceId: id,
        statusCode: 200,
      });

      return tx.product.findUniqueOrThrow({ where: { id } });
    });

    return Response.json({ data: product });
  },
);
