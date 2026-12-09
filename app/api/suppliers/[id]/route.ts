import type { Prisma } from "@/app/generated/prisma/client";
import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/api/audit";
import { EMAIL_PATTERN } from "@/lib/api/constants";
import {
  isNonEmptyString,
  isOptionalString,
  parseJsonBody,
  toNullableTrimmed,
} from "@/lib/api/request";

export const GET = withAuth<{ id: string }>(
  { scope: "suppliers:read", errorMessage: "Failed to fetch supplier" },
  async (_request, auth, { params }) => {
    const { id } = await params;

    const supplier = await prisma.supplier.findFirst({
      where: { id, tenantId: auth.tenantId },
    });

    if (!supplier) {
      throw new ApiError(404, "Supplier not found");
    }

    return Response.json({ data: supplier });
  },
);

/** แก้ไข name, email, phone, isActive (email/phone ส่ง null หรือ "" เพื่อล้างค่า) */
export const PATCH = withAuth<{ id: string }>(
  {
    scope: "suppliers:write",
    errorMessage: "Failed to update supplier",
  },
  async (request, auth, { params }) => {
    const { id } = await params;
    const body = await parseJsonBody(request);
    const data: Prisma.SupplierUpdateManyMutationInput = {};

    if ("name" in body) {
      if (!isNonEmptyString(body.name)) {
        throw new ApiError(400, "name must be a non-empty string");
      }
      data.name = body.name.trim();
    }

    if ("email" in body) {
      const email = toNullableTrimmed(body.email);

      if (
        !isOptionalString(body.email) ||
        (email !== null && !EMAIL_PATTERN.test(email))
      ) {
        throw new ApiError(400, "email is invalid");
      }
      data.email = email;
    }

    if ("phone" in body) {
      if (!isOptionalString(body.phone)) {
        throw new ApiError(400, "phone must be a string or null");
      }
      data.phone = toNullableTrimmed(body.phone);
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
        "Provide at least one of: name, email, phone, isActive",
      );
    }

    const supplier = await prisma.$transaction(async (tx) => {
      const result = await tx.supplier.updateMany({
        where: { id, tenantId: auth.tenantId },
        data,
      });

      if (result.count !== 1) {
        throw new ApiError(404, "Supplier not found");
      }

      await writeAuditLog(tx, auth, request, {
        action: "SUPPLIER_UPDATED",
        resourceType: "Supplier",
        resourceId: id,
        statusCode: 200,
      });

      return tx.supplier.findUniqueOrThrow({ where: { id } });
    });

    return Response.json({ data: supplier });
  },
);
