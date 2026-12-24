import { correlationMiddleware, getCorrelationId, getLogger } from "@vsfedorenko/next-logger";

/** An Edge route that imports the main entry and logs two ways. */
export const runtime = "edge";
export const dynamic = "force-dynamic";

const withCorrelation = correlationMiddleware();

export async function GET(request: Request): Promise<Response> {
  return withCorrelation(request, () => {
    console.info("E2E_EDGE_CONSOLE", { requestId: getCorrelationId() });
    getLogger().withTag("edge").warn("E2E_EDGE_LOGGER");
    return Response.json({ correlationId: getCorrelationId() });
  });
}
