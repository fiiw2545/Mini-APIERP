import "dotenv/config";

/**
 * หา connection string ของฐานข้อมูลสำหรับทดสอบ
 *  1) TEST_DATABASE_URL ถ้ากำหนดไว้
 *  2) ไม่เช่นนั้นใช้ DATABASE_URL แต่ต่อท้ายชื่อฐานข้อมูลด้วย _test (mini_erp → mini_erp_test)
 *
 * กันพลาด: ถ้าชื่อฐานข้อมูลสุดท้ายไม่ลงท้ายด้วย "_test" จะ throw ทันที
 * เพื่อไม่ให้ชุดทดสอบเขียนข้อมูลลงฐานข้อมูลจริง
 */
export function resolveTestDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  const base = explicit ?? process.env.DATABASE_URL;

  if (!base) {
    throw new Error("Set TEST_DATABASE_URL (or DATABASE_URL) to run the tests");
  }

  const url = new URL(base);
  let dbName = decodeURIComponent(url.pathname.replace(/^\//, ""));

  if (!explicit && !dbName.endsWith("_test")) {
    dbName = `${dbName}_test`;
    url.pathname = `/${dbName}`;
  }

  if (!dbName.endsWith("_test")) {
    throw new Error(
      `Refusing to run tests against database "${dbName}": name must end with "_test"`,
    );
  }

  return url.toString();
}

/** URL ของฐานข้อมูล postgres กลาง ไว้สร้างฐานข้อมูลทดสอบถ้ายังไม่มี */
export function adminDatabaseUrl(testUrl: string): string {
  const url = new URL(testUrl);
  url.pathname = "/postgres";
  url.search = "";

  return url.toString();
}
