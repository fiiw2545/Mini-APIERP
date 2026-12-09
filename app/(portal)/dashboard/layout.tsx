import Link from "next/link";
import { logoutAction } from "../actions";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <nav className="mb-6 flex items-center gap-4 border-b border-zinc-200 pb-3 text-sm dark:border-zinc-800">
        <span className="font-semibold">Mini ERP API</span>
        <Link href="/dashboard/keys" className="underline">API key</Link>
        <Link href="/dashboard/alerts" className="underline">แจ้งเตือนสต็อกต่ำ</Link>
        <form action={logoutAction} className="ml-auto">
          <button type="submit" className="underline">ออกจากระบบ</button>
        </form>
      </nav>
      {children}
    </div>
  );
}
