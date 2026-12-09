import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Liveness + readiness: ตอบ 200 เมื่อแอปและฐานข้อมูลพร้อม, 503 เมื่อต่อ DB ไม่ได้ */
export async function GET() {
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
