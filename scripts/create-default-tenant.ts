import "dotenv/config";
import prisma from "../lib/prisma";

/**
 * สร้าง tenant (ถ้ายังไม่มี)
 *   npm run tenant:create                      → DEFAULT / "Default Organization"
 *   npm run tenant:create -- ACME "Acme Co."   → รหัส ACME
 */
async function main() {
  const code = (process.argv[2] ?? "DEFAULT").trim().toUpperCase();
  const name = (process.argv[3] ?? (code === "DEFAULT" ? "Default Organization" : code)).trim();

  if (!/^[A-Z0-9_-]{1,32}$/.test(code)) {
    throw new Error("Tenant code must be 1-32 chars of A-Z, 0-9, _ or -");
  }

  const tenant = await prisma.tenant.upsert({
    where: { code },
    update: {},
    create: { name, code, isActive: true },
  });

  console.log(tenant);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
