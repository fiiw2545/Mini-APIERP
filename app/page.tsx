import Link from "next/link";

const endpoints = [
  ["/api/health", "ตรวจสถานะแอปและฐานข้อมูล (ไม่ต้องใช้ API key)"],
  ["/api/products", "สินค้า"],
  ["/api/suppliers", "ผู้ขาย"],
  ["/api/purchase-orders", "ใบสั่งซื้อ: ยืนยัน ยกเลิก รับของ"],
  ["/api/sales/orders", "ใบขาย: ตัดสต็อก ยกเลิกแล้วคืนสต็อก"],
  ["/api/stock/movements", "ประวัติการเคลื่อนไหวสต็อก"],
  ["/api/reports/stock", "รายงานสต็อกและสินค้าใกล้หมด"],
  ["/api/alerts/low-stock", "แจ้งเตือนสินค้าใกล้หมด"],
  ["/api/audit-logs", "ประวัติการเปลี่ยนแปลงข้อมูล"],
] as const;

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Mini ERP API</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          REST API แบบหลาย tenant ยืนยันตัวตนด้วย API key ส่งใน header{" "}
          <code className="rounded bg-black/[.06] px-1.5 py-0.5 font-mono text-[0.9em] dark:bg-white/[.08]">
            Authorization: Bearer &lt;key&gt;
          </code>
        </p>
      </header>

      <div className="flex gap-3 text-sm">
        <Link href="/signup" className="rounded bg-zinc-900 px-4 py-2 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">
          สมัครเพื่อขอ API key
        </Link>
        <Link href="/login" className="rounded border border-zinc-400 px-4 py-2">
          เข้าสู่ระบบ
        </Link>
      </div>

      <ul className="flex flex-col divide-y divide-black/[.08] rounded-lg border border-black/[.08] dark:divide-white/[.145] dark:border-white/[.145]">
        {endpoints.map(([path, description]) => (
          <li
            key={path}
            className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between"
          >
            <code className="font-mono text-sm">{path}</code>
            <span className="text-sm text-zinc-600 dark:text-zinc-400">
              {description}
            </span>
          </li>
        ))}
      </ul>

      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        รายละเอียด scope, ตัวอย่างคำขอ และรหัสข้อผิดพลาดอยู่ใน README ของโปรเจกต์
      </p>
    </main>
  );
}
