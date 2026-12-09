import { resolveTestDatabaseUrl } from "./test-db";

// ต้องตั้งก่อนที่ lib/prisma.ts จะถูก import เพื่อให้ทุกเทสต์ใช้ฐานข้อมูล *_test เท่านั้น
process.env.DATABASE_URL = resolveTestDatabaseUrl();
