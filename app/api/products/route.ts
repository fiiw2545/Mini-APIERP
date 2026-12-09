import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { PRICE_INTEGER_DIGITS } from "@/lib/api/constants";
import {
  isNonEmptyString,
  paginatedResponse,
  parseBooleanParam,
  parseJsonBody,
  parseMoney,
  parsePagination,
  parseStringParam,
} from "@/lib/api/request";


export const GET = withAuth(
  { scope: "products:read", errorMessage: "Failed to fetch products" },
  async (request, auth) => {
    const pagination = parsePagination(request);
    const q = parseStringParam(request, "q");
    const isActive = parseBooleanParam(request, "isActive");

    const where: Prisma.ProductWhereInput = {
      tenantId: auth.tenantId,
      ...(isActive !== undefined ? { isActive } : {}),
      ...(q
        ? {
            OR: [
              { sku: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
      }),
      prisma.product.count({ where }),
    ]);

    return paginatedResponse(products, total, pagination);
  },
);

export const POST = withAuth(
  {
    scope: "products:write",
    errorMessage: "Failed to create product",
    prismaErrors: { P2002: "SKU already exists" },
  },
  async (request, auth) => {
    const { sku, name, price, reorderLevel } = await parseJsonBody(request);

    const level = reorderLevel ?? 0;
    const parsedPrice = parseMoney(price, PRICE_INTEGER_DIGITS);

    if (
      !isNonEmptyString(sku) ||
      !isNonEmptyString(name) ||
      parsedPrice === null ||
      typeof level !== "number" ||
      !Number.isInteger(level) ||
      level < 0
    ) {
      throw new ApiError(
        400,
        "Invalid product data: price must be >= 0 with at most 2 decimals and 8 integer digits",
      );
    }

    const product = await prisma.$transaction(async (tx) => {
      const createdProduct = await tx.product.create({
        data: {
          tenantId: auth.tenantId,
          sku: sku.trim(),
          name: name.trim(),
          price: parsedPrice,
          stock: 0,
          reorderLevel: level,
        },
      });

      await writeAuditLog(tx, auth, request, {
        action: "PRODUCT_CREATED",
        resourceType: "Product",
        resourceId: createdProduct.id,
        statusCode: 201,
      });

      return createdProduct;
    });

    return Response.json({ data: product }, { status: 201 });
  },
);
