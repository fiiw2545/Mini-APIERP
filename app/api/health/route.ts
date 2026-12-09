import { connection } from "next/server";
import prisma from "@/lib/prisma";

/** Liveness + readiness: ตอบ 200 เมื่อแอปและฐานข้อมูลพร้อม, 503 เมื่อต่อ DB ไม่ได้ */
export async function GET() {
  // cacheComponents เปิดอยู่: ห้ามใช้ `dynamic = "force-dynamic"` จึงใช้ connection()
  // เพื่อให้ตรวจ DB ทุก request ไม่ถูก prerender ตอน build
  await connection();

  try {
    await prisma.$queryRaw`SELECT 1`;

    return Response.json({ status: "ok", database: "up" });
  } catch (error) {
    console.error("Health check failed:", error);

    return Response.json(
      { status: "error", database: "down" },
      { status: 503 },
    );
  }
}
