import { Prisma } from "@/app/generated/prisma/client";
import { ApiError } from "@/lib/api/errors";

/** อ่าน body เป็น JSON object (ไม่รับ array / null / primitive) */
export async function parseJsonBody(
  request: Request,
): Promise<Record<string, unknown>> {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "Request body must be valid JSON");
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "Invalid request body");
  }

  return body as Record<string, unknown>;
}

/** เหมือน parseJsonBody แต่ body ว่างได้ (คืน {}) ใช้กับ endpoint ที่ body เป็นทางเลือก */
export async function parseOptionalJsonBody(
  request: Request,
): Promise<Record<string, unknown>> {
  const text = await request.text();

  if (!text.trim()) {
    return {};
  }

  let body: unknown;

  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, "Request body must be valid JSON");
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError(400, "Invalid request body");
  }

  return body as Record<string, unknown>;
}

export type Pagination ={ page: number; limit: number; skip: number };

/** อ่าน ?page=&limit= จาก URL (page >= 1, 1 <= limit <= 100) */
export function parsePagination(request: Request): Pagination {
  const url = new URL(request.url);
  const page = Number(url.searchParams.get("page") ?? 1);
  const limit = Number(url.searchParams.get("limit") ?? 20);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new ApiError(
      400,
      "page must be >= 1 and limit must be between 1 and 100",
    );
  }

  return { page, limit, skip: (page - 1) * limit };
}

/** อ่าน query string เป็น enum (คืน undefined ถ้าไม่ได้ส่งมา, 400 ถ้าค่าไม่อยู่ในรายการ) */
export function parseEnumParam<T extends string>(
  request: Request,
  name: string,
  allowed: readonly T[],
): T | undefined {
  const value = new URL(request.url).searchParams.get(name);

  if (value === null || value === "") {
    return undefined;
  }

  if (!(allowed as readonly string[]).includes(value)) {
    throw new ApiError(400, `${name} must be one of: ${allowed.join(", ")}`);
  }

  return value as T;
}

/** อ่าน query string เป็น boolean ("true" / "false") */
export function parseBooleanParam(
  request: Request,
  name: string,
): boolean | undefined {
  const value = new URL(request.url).searchParams.get(name);

  if (value === null || value === "") {
    return undefined;
  }

  if (value !== "true" && value !== "false") {
    throw new ApiError(400, `${name} must be true or false`);
  }

  return value === "true";
}

/** อ่าน query string เป็นวันที่ (ISO 8601) */
export function parseDateParam(
  request: Request,
  name: string,
): Date | undefined {
  const value = new URL(request.url).searchParams.get(name);

  if (value === null || value === "") {
    return undefined;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new ApiError(400, `${name} must be a valid ISO 8601 date`);
  }

  return date;
}

/** อ่าน query string เป็นข้อความ (trim แล้ว, ว่าง = undefined) */
export function parseStringParam(
  request: Request,
  name: string,
): string | undefined {
  const value = new URL(request.url).searchParams.get(name)?.trim();

  return value ? value : undefined;
}

/** สร้าง response แบบแบ่งหน้าในรูปแบบเดียวกันทุก endpoint */
export function paginatedResponse<T>(
  data: T[],
  total: number,
  { page, limit }: Pagination,
): Response {
  return Response.json({
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
}

/** เช็คว่าเป็นจำนวนเต็มบวก (ใช้กับ quantity) */
export function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/** เช็คว่าเป็น string ที่ไม่ว่าง */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** undefined / null / string ถือว่าใช้ได้สำหรับฟิลด์ optional */
export function isOptionalString(
  value: unknown,
): value is string | null | undefined {
  return value === undefined || value === null || typeof value === "string";
}

/** แปลง string optional ให้เป็น string ที่ trim แล้ว หรือ null ถ้าว่าง */
export function toNullableTrimmed(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

/**
 * แปลงค่าเงิน (number หรือ string เช่น "199.50") เป็น Prisma.Decimal
 * - ต้องไม่ติดลบ
 * - ทศนิยมไม่เกิน 2 ตำแหน่ง
 * - จำนวนหลักหน้าจุดไม่เกิน integerDigits (ให้ตรงกับ @db.Decimal(p, 2) โดย integerDigits = p - 2)
 * คืน null ถ้าไม่ผ่าน
 */
export function parseMoney(
  value: unknown,
  integerDigits: number,
): Prisma.Decimal | null {
  if (typeof value === "number" && !Number.isFinite(value)) {
    return null;
  }

  if (typeof value !== "number" && typeof value !== "string") {
    return null;
  }

  const text = String(value).trim();
  const pattern = new RegExp(`^\\d{1,${integerDigits}}(\\.\\d{1,2})?$`);

  return pattern.test(text) ? new Prisma.Decimal(text) : null;
}

/** เช็คว่าผลรวมยังเก็บลงคอลัมน์ Decimal(p, 2) ได้ (integerDigits = p - 2) */
export function fitsMoney(value: Prisma.Decimal, integerDigits: number) {
  return value.lt(new Prisma.Decimal(10).pow(integerDigits));
}
