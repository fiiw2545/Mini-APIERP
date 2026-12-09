import { expiryHeaders, requireApiKey, type ApiKeyAuth } from "@/lib/auth/api-key";
import { rateLimitHeaders } from "@/lib/rate-limit";
import {
  errorResponse,
  handleRouteError,
  type PrismaErrorMessages,
} from "@/lib/api/errors";

type RouteCtx<P> = { params: Promise<P> };

type Options = {
  /** scope ที่ API key ต้องมี เช่น "products:read" */
  scope: string;
  /** ข้อความเมื่อเกิด error ที่ไม่ได้คาดไว้ (500) */
  errorMessage: string;
  /** ข้อความสำหรับ error ของ Prisma ที่รู้จัก */
  prismaErrors?: PrismaErrorMessages;
};

/**
 * ห่อ route handler ด้วย
 * 1) ตรวจ API key + scope + rate limit (401/403/429) และแนบ header X-RateLimit-* ในทุก response
 * 2) try/catch กลาง: ApiError → status ที่กำหนด, Prisma P2002/P2025, อื่นๆ → 500
 */
export function withAuth<P = Record<string, never>>(
  { scope, errorMessage, prismaErrors }: Options,
  handler: (
    request: Request,
    auth: ApiKeyAuth,
    ctx: RouteCtx<P>,
  ) => Promise<Response>,
) {
  return async (request: Request, ctx: RouteCtx<P>): Promise<Response> => {
    try {
      const auth = await requireApiKey(request, scope);

      if (!auth.ok) {
        return errorResponse(auth.status, auth.error, undefined, auth.headers);
      }

      const response = await handler(
        request,
        {
          apiKeyId: auth.apiKeyId,
          clientName: auth.clientName,
          tenantId: auth.tenantId,
        },
        ctx,
      );

      for (const [name, value] of Object.entries({
        ...rateLimitHeaders(auth.rateLimit),
        ...expiryHeaders(auth.expiresAt),
      })) {
        response.headers.set(name, value);
      }

      return response;
    } catch (error) {
      return handleRouteError(error, errorMessage, prismaErrors);
    }
  };
}
