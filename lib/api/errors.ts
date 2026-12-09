const DEFAULT_CODES: Record<number, string> = {
  400: "VALIDATION_ERROR",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  429: "RATE_LIMITED",
  500: "INTERNAL_ERROR",
  503: "SERVICE_UNAVAILABLE",
};

/**
 * Error ที่ตั้งใจโยนจาก route เพื่อตอบกลับด้วย status code ที่กำหนด
 * (เช่น 400 validation, 404 not found, 409 conflict)
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = DEFAULT_CODES[status] ?? "ERROR",
  ) {
    super(message);
  }
}

/**
 * รูปแบบ error เดียวกันทุก endpoint:
 *   { error: "ข้อความ", code: "NOT_FOUND" }
 * (คง `error` เป็น string เหมือนเดิมเพื่อไม่ให้ client เก่าพัง และเพิ่ม `code` ไว้ให้โปรแกรมแยกประเภท error)
 */
export function errorResponse(
  status: number,
  message: string,
  code: string = DEFAULT_CODES[status] ?? "ERROR",
  headers?: HeadersInit,
): Response {
  return Response.json({ error: message, code }, { status, headers });
}

/** ข้อความสำหรับ error ของ Prisma ที่รู้จัก แยกตาม route */
export type PrismaErrorMessages = {
  /** unique constraint ซ้ำ → 409 */
  P2002?: string;
  /** ไม่พบ record ที่จะ update/delete → 404 */
  P2025?: string;
};

function prismaErrorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    return typeof error.code === "string" ? error.code : undefined;
  }
  return undefined;
}

/** แปลง error ใดๆ ให้เป็น Response ที่เหมาะสม */
export function handleRouteError(
  error: unknown,
  fallbackMessage: string,
  prismaMessages: PrismaErrorMessages = {},
): Response {
  if (error instanceof ApiError) {
    return errorResponse(error.status, error.message, error.code);
  }

  // สัญญาณภายในของ Next (เช่น NEXT_PRERENDER_INTERRUPTED ตอนอ่าน request.headers ระหว่าง build)
  // ต้องปล่อยให้ Next จัดการเอง ห้ามแปลงเป็น 500
  if (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_")
  ) {
    throw error;
  }

  const code = prismaErrorCode(error);

  if (code === "P2002" && prismaMessages.P2002) {
    return errorResponse(409, prismaMessages.P2002);
  }

  if (code === "P2025" && prismaMessages.P2025) {
    return errorResponse(404, prismaMessages.P2025);
  }

  console.error(`${fallbackMessage}:`, error);

  return errorResponse(500, fallbackMessage);
}
