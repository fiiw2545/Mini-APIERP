import prisma from "@/lib/prisma";
import { withAuth } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { salesOrderInclude } from "@/lib/api/includes";

export const GET = withAuth<{ id: string }>(
  { scope: "sales:read", errorMessage: "Failed to fetch sales order" },
  async (_request, auth, { params }) => {
    const { id } = await params;

    const order = await prisma.salesOrder.findFirst({
      where: { id, tenantId: auth.tenantId },
      include: salesOrderInclude,
    });

    if (!order) {
      throw new ApiError(404, "Sales order not found");
    }

    return Response.json({ data: order });
  },
);
