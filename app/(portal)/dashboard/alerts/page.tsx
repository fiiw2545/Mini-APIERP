import { Suspense } from "react";
import prisma from "@/lib/prisma";
import { requireUser } from "@/lib/portal/session";
import { acknowledgeAlertAction } from "../../actions";

export const metadata = { title: "แจ้งเตือนสต็อกต่ำ | Mini ERP API" };

export default function AlertsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">กำลังโหลด...</p>}>
      <AlertsContent />
    </Suspense>
  );
}

async function AlertsContent() {
  const user = await requireUser();
  const alerts = await prisma.lowStockAlert.findMany({
    where: { tenantId: user.tenantId, acknowledgedAt: null },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { product: { select: { sku: true, name: true, stock: true } } },
  });

  return (
    <div>
      <h1 className="mb-3 text-xl font-semibold">แจ้งเตือนสต็อกต่ำ</h1>
      <p className="mb-4 text-sm text-zinc-500">
        สินค้าที่ตั้ง reorderLevel มากกว่า 0 และสต็อกลดลงถึงหรือต่ำกว่าระดับนั้น
        รายการจะปิดเองเมื่อสต็อกกลับมาสูงกว่าระดับ
      </p>
      {alerts.length === 0 ? (
        <p className="text-sm text-zinc-500">ไม่มีสินค้าใกล้หมด</p>
      ) : (
        <ul className="space-y-2">
          {alerts.map((alert) => (
            <li key={alert.id} className="flex items-center gap-3 rounded border border-zinc-200 p-3 text-sm dark:border-zinc-800">
              <div className="flex-1">
                <strong>{alert.product.name}</strong>{" "}
                <code className="text-zinc-500">{alert.product.sku}</code>
                <p className="text-zinc-500">
                  สต็อกตอนแจ้ง {alert.stock} (ระดับสั่งซื้อ {alert.reorderLevel}) · ตอนนี้ {alert.product.stock} ·{" "}
                  {alert.createdAt.toLocaleString("th-TH")}
                </p>
              </div>
              <form action={acknowledgeAlertAction}>
                <input type="hidden" name="alertId" value={alert.id} />
                <button type="submit" className="rounded border border-zinc-400 px-2 py-1 text-xs">รับทราบ</button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
