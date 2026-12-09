import type { Prisma } from "@/app/generated/prisma/client";

/** ข้อมูลสินค้าแบบย่อที่แนบไปกับ order/movement */
export const productSummarySelect = {
  sku: true,
  name: true,
} satisfies Prisma.ProductSelect;

/** include มาตรฐานของ PurchaseOrder (supplier + items + product) */
export const purchaseOrderInclude = {
  supplier: {
    select: {
      supplierCode: true,
      name: true,
    },
  },
  items: {
    include: {
      product: { select: productSummarySelect },
    },
  },
} satisfies Prisma.PurchaseOrderInclude;

/** include มาตรฐานของ SalesOrder (items + product) */
export const salesOrderInclude = {
  items: {
    include: {
      product: { select: productSummarySelect },
    },
  },
} satisfies Prisma.SalesOrderInclude;
