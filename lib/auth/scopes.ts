/** scope ทั้งหมดที่ API รู้จัก ใช้ตรวจตอนสร้าง key (portal / สคริปต์) และในเทสต์ */
export const ALL_SCOPES = [
  "products:read",
  "products:write",
  "suppliers:read",
  "suppliers:write",
  "purchase-orders:read",
  "purchase-orders:write",
  "purchase-orders:confirm",
  "purchase-orders:cancel",
  "receipts:write",
  "sales:read",
  "sales:write",
  "sales:cancel",
  "stock:read",
  "stock:adjust",
  "reports:read",
  "audit:read",
  "alerts:read",
  "alerts:write",
] as const;

export type Scope = (typeof ALL_SCOPES)[number];

export function isKnownScope(scope: string): scope is Scope {
  return (ALL_SCOPES as readonly string[]).includes(scope);
}
