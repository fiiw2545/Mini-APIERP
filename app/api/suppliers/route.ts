import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { EMAIL_PATTERN } from "@/lib/api/constants";
import {
  isNonEmptyString,
  isOptionalString,
  paginatedResponse,
  parseBooleanParam,
  parseJsonBody,
  parsePagination,
  parseStringParam,
  toNullableTrimmed,
} from "@/lib/api/request";

export const POST = withAuth(
  {
    scope: "suppliers:write",
    errorMessage: "Failed to create supplier",
    prismaErrors: { P2002: "Supplier code already exists" },
  },
  async (request, auth) => {
    const { supplierCode, name, email, phone } = await parseJsonBody(request);

    const emailValue = toNullableTrimmed(email);

    if (
      !isNonEmptyString(supplierCode) ||
      !isNonEmptyString(name) ||
      !isOptionalString(email) ||
      !isOptionalString(phone) ||
      (emailValue !== null && !EMAIL_PATTERN.test(emailValue))
    ) {
      throw new ApiError(400, "Invalid supplier data");
    }

    const supplier = await prisma.$transaction(async (tx) => {
      const createdSupplier = await tx.supplier.create({
        data: {
          tenantId: auth.tenantId,
          supplierCode: supplierCode.trim(),
          name: name.trim(),
          email: emailValue,
          phone: toNullableTrimmed(phone),
        },
      });

      await writeAuditLog(tx, auth, request, {
        action: "SUPPLIER_CREATED",
        resourceType: "Supplier",
        resourceId: createdSupplier.id,
        statusCode: 201,
      });

      return createdSupplier;
    });

    return Response.json({ data: supplier }, { status: 201 });
  },
);

export const GET = withAuth(
  { scope: "suppliers:read", errorMessage: "Failed to fetch suppliers" },
  async (request, auth) => {
    const pagination = parsePagination(request);
    const q = parseStringParam(request, "q");
    const isActive = parseBooleanParam(request, "isActive");

    const where: Prisma.SupplierWhereInput = {
      tenantId: auth.tenantId,
      ...(isActive !== undefined ? { isActive } : {}),
      ...(q
        ? {
            OR: [
              { supplierCode: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [suppliers, total] = await Promise.all([
      prisma.supplier.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { supplierCode: "asc" },
      }),
      prisma.supplier.count({ where }),
    ]);

    return paginatedResponse(suppliers, total, pagination);
  },
);
