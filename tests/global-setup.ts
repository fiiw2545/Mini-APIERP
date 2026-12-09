import { execSync } from "node:child_process";
import { Client } from "pg";
import { adminDatabaseUrl, resolveTestDatabaseUrl } from "./test-db";

/** รันครั้งเดียวก่อนทุกไฟล์ทดสอบ: สร้างฐานข้อมูลทดสอบถ้ายังไม่มี แล้ว apply migration */
export default async function globalSetup() {
  const testUrl = resolveTestDatabaseUrl();
  const dbName = decodeURIComponent(new URL(testUrl).pathname.slice(1));

  const admin = new Client({ connectionString: adminDatabaseUrl(testUrl) });
  await admin.connect();

  try {
    const exists = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName],
    );

    if (exists.rowCount === 0) {
      // ชื่อผ่านการตรวจแล้วว่าลงท้ายด้วย _test และเป็นตัวอักษร/ตัวเลข/_ เท่านั้น
      if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
        throw new Error(`Unsafe database name: ${dbName}`);
      }
      await admin.query(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await admin.end();
  }

  execSync("npx prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: testUrl },
  });
}
