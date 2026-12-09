import { Prisma } from "@/app/generated/prisma/client";
import { ApiError } from "@/lib/api/errors";
import { PURCHASE_MONEY_INTEGER_DIGITS } from "@/lib/api/constants";
import {
  fitsMoney,
  isNonEmptyString,
  isPositiveInt,
  parseMoney,
} from "@/lib/api/request";

export type ParsedPurchaseItem = {
  productId: string;
  quantity: number;
  receivedQuantity: 0;
  unitCost: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
};

/** ตรวจและแปลง items ของใบสั่งซื้อ (ใช้ทั้งตอนสร้างและตอนแก้ไข DRAFT) */
export function parsePurchaseItems(items: unknown): {
  items: ParsedPurchaseItem[];
  total: Prisma.Decimal;
} {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ApiError(400, "Invalid purchase order");
  }

  const parsed = items.map((item: unknown): ParsedPurchaseItem => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new ApiError(400, "Invalid purchase order");
    }

    const row = item as Record<string, unknown>;
    const unitCost = parseMoney(row.unitCost, PURCHASE_MONEY_INTEGER_DIGITS);

    if (
      !isNonEmptyString(row.productId) ||
      !isPositiveInt(row.quantity) ||
      unitCost === null
    ) {
      throw new ApiError(400, "Invalid purchase order");
    }

    const lineTotal = unitCost.mul(row.quantity);

    if (!fitsMoney(lineTotal, PURCHASE_MONEY_INTEGER_DIGITS)) {
      throw new ApiError(400, "Line total is too large");
    }

    return {
      productId: row.productId.trim(),
      quantity: row.quantity,
      receivedQuantity: 0,
      unitCost,
      lineTotal,
    };
  });

  if (new Set(parsed.map((item) => item.productId)).size !== parsed.length) {
    throw new ApiError(400, "Each product can appear only once in the order");
  }

  const total = parsed.reduce(
    (sum, item) => sum.plus(item.lineTotal),
    new Prisma.Decimal(0),
  );

  if (!fitsMoney(total, PURCHASE_MONEY_INTEGER_DIGITS)) {
    throw new ApiError(400, "Order total is too large");
  }

  return { items: parsed, total };
}

/** สินค้าทุกตัวต้องอยู่ใน tenant นี้ (404) และยังเปิดใช้งานอยู่ (409) */
export async function assertProductsUsable(
  tx: Prisma.TransactionClient,
  tenantId: string,
  productIds: string[],
) {
  const products = await tx.product.findMany({
    where: { id: { in: productIds }, tenantId },
    select: { id: true, sku: true, isActive: true },
  });

  if (products.length !== productIds.length) {
    throw new ApiError(404, "One or more products were not found");
  }

  const inactive = products.find((product) => !product.isActive);

  if (inactive) {
    throw new ApiError(409, `Product ${inactive.sku} is inactive`);
  }
}

/** ผู้ขายต้องอยู่ใน tenant นี้ (404) และยังเปิดใช้งานอยู่ (409) */
export async function requireActiveSupplier(
  tx: Prisma.TransactionClient,
  tenantId: string,
  supplierId: string,
) {
  const supplier = await tx.supplier.findFirst({
    where: { id: supplierId, tenantId },
  });

  if (!supplier) {
    throw new ApiError(404, "Supplier not found");
  }

  if (!supplier.isActive) {
    throw new ApiError(409, "Supplier is inactive");
  }

  return supplier;
}
