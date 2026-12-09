/** Product.price เป็น Decimal(10, 2) → หน้าจุดได้สูงสุด 8 หลัก */
export const PRICE_INTEGER_DIGITS = 8;

/** unitCost / lineTotal / total ของใบสั่งซื้อเป็น Decimal(12, 2) → หน้าจุดได้สูงสุด 10 หลัก */
export const PURCHASE_MONEY_INTEGER_DIGITS = 10;

/** SalesOrder.total / SalesItem.lineTotal เป็น Decimal(10, 2) */
export const SALES_MONEY_INTEGER_DIGITS = 8;

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** ค่าสูงสุดของคอลัมน์ Int ใน Postgres (ใช้กับ stock) */
export const MAX_INT = 2_147_483_647;
