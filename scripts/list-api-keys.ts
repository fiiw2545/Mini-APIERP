import "dotenv/config";
import prisma from "../lib/prisma";

async function main() {
  const keys = await prisma.apiKey.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      tenant: { select: { code: true } },
      scopes: true,
      isActive: true,
      expiresAt: true,
      lastUsedAt: true,
      createdAt: true,
    },
  });

  const now = new Date();

  const rows = keys.map((key) => {
    const expired = key.expiresAt !== null && key.expiresAt <= now;

    return {
      id: key.id,
      name: key.name,
      tenant: key.tenant.code,
      prefix: key.keyPrefix,
      status: !key.isActive ? "REVOKED" : expired ? "EXPIRED" : "ACTIVE",
      scopes: key.scopes.join(", "),
      expiresAt: key.expiresAt?.toISOString() ?? "Never",
      daysRemaining: key.expiresAt
        ? Math.ceil((key.expiresAt.getTime() - now.getTime()) / 86_400_000)
        : null,
      lastUsedAt: key.lastUsedAt?.toISOString() ?? "Never",
      createdAt: key.createdAt.toISOString(),
    };
  });

  console.table(rows);
}

main()
  .catch((error) => {
    console.error("Failed to list API keys:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
