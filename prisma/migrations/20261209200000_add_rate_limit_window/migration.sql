-- CreateTable
CREATE TABLE "RateLimitWindow" (
    "keyId" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitWindow_pkey" PRIMARY KEY ("keyId")
);
