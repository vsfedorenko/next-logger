import { NextResponse, type NextRequest } from "next/server";
import { CORRELATION_HEADER, getLogger, withCorrelationHeader } from "@vsfedorenko/next-logger";

/**
 * Edge middleware: importing the main entry must not break the build, and
 * getLogger() works without init(). The ID it puts on the request reaches the
 * route below, which logs it again.
 */
export function middleware(request: NextRequest): NextResponse {
  const headers = withCorrelationHeader(request);
  getLogger().withTag("middleware").info("E2E_MIDDLEWARE", { requestId: headers.get(CORRELATION_HEADER) });
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/api/edge"] };
