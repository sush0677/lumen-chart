import { handleVendorHttp } from "../../apps/demo/proxy/vendor-http.mjs";

export async function GET(request: Request): Promise<Response> {
  return (
    (await handleVendorHttp(request)) ??
    new Response(JSON.stringify({ error: "not found" }), {
      status: 404,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    })
  );
}
