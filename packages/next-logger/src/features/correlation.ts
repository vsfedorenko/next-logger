/**
 * Correlation IDs: one ID per request, attached to every entry logged while
 * the request is handled, and propagated from an incoming `X-Request-ID`.
 *
 * ```ts
 * const withCorrelation = correlationMiddleware();
 * export function GET(request: Request) {
 *   return withCorrelation(request, () => {
 *     console.info("listing orders"); // → carries { requestId }
 *     return Response.json(orders);
 *   });
 * }
 * ```
 *
 * The ID lives in the request-scoped {@link LogContext} under `requestId`.
 */

import { getCurrentLogContext, runWithLogContext, type LogContext } from "./request-scoped.js";

/** The header read by {@link correlationMiddleware}. */
export const CORRELATION_HEADER = "X-Request-ID";

/** The {@link LogContext} key holding the ID. */
export const CORRELATION_CONTEXT_KEY = "requestId" as const;

/** Longest incoming ID accepted (longer values are replaced by a fresh one). */
const MAX_ID_LENGTH = 128;
/** Accepted incoming IDs: printable ASCII without spaces or quotes. */
const SAFE_ID = /^[A-Za-z0-9._:/+=@-]+$/;

/** The active correlation ID, or `null` (outside a scope or before one is set). */
export function getCorrelationId(): string | null {
  const id = getCurrentLogContext()?.[CORRELATION_CONTEXT_KEY];
  return typeof id === "string" && id !== "" ? id : null;
}

/**
 * Sets the correlation ID of the active scope.
 *
 * @throws Outside a {@link runWithLogContext} scope.
 */
export function setCorrelationId(id: string): void {
  const context = getCurrentLogContext();
  if (!context) {
    throw new Error("setCorrelationId() must be called inside a runWithLogContext() scope");
  }
  context[CORRELATION_CONTEXT_KEY] = id;
}

/**
 * Returns the active correlation ID, generating (and storing, inside a scope)
 * a random UUID when there is none.
 */
export function getOrCreateCorrelationId(): string {
  const existing = getCorrelationId();
  if (existing) return existing;
  const id = crypto.randomUUID();
  const context = getCurrentLogContext();
  if (context) context[CORRELATION_CONTEXT_KEY] = id;
  return id;
}

/**
 * Validates an incoming ID. Request headers are attacker-controlled, so only
 * short, printable, space-free values are trusted — anything else (newlines
 * that could forge log lines, megabyte headers) is replaced by a fresh UUID.
 */
export function sanitiseCorrelationId(raw: string | null | undefined): string | null {
  const id = raw?.trim();
  if (!id || id.length > MAX_ID_LENGTH || !SAFE_ID.test(id)) return null;
  return id;
}

/** Anything with a `headers.get()` — a `Request`, a `NextRequest`. */
export interface CorrelationRequest {
  headers: { get(name: string): string | null };
}

/**
 * Returns a copy of `request`'s headers that carries a valid `X-Request-ID`:
 * the incoming one when it passes {@link sanitiseCorrelationId}, a fresh
 * UUID otherwise. For middleware, which can't share a log scope with the
 * route it forwards to — pass the headers on and the route's
 * {@link correlationMiddleware} picks up the same ID:
 *
 * ```ts
 * // middleware.ts (or proxy.ts)
 * export function middleware(request: NextRequest) {
 *   const headers = withCorrelationHeader(request);
 *   return NextResponse.next({ request: { headers } });
 * }
 * ```
 */
export function withCorrelationHeader(request: { headers: Headers }): Headers {
  const headers = new Headers(request.headers);
  const id = sanitiseCorrelationId(headers.get(CORRELATION_HEADER)) ?? crypto.randomUUID();
  headers.set(CORRELATION_HEADER, id);
  return headers;
}

/**
 * Returns a handler wrapper: it takes the ID from the request's
 * `X-Request-ID` header (when valid) or generates one, then runs `next`
 * inside a log scope that carries it (on top of any enclosing context).
 */
export function correlationMiddleware(): <T>(request: CorrelationRequest, next: () => T) => T {
  return <T>(request: CorrelationRequest, next: () => T): T => {
    const id = sanitiseCorrelationId(request.headers.get(CORRELATION_HEADER)) ?? crypto.randomUUID();
    const context: LogContext = { ...getCurrentLogContext(), [CORRELATION_CONTEXT_KEY]: id };
    return runWithLogContext(context, next);
  };
}
