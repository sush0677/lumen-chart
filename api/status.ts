import { handleVendorHttp } from "../apps/demo/proxy/vendor-http.ts";

export async function GET(request: Request): Promise<Response> {
  try {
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
  } catch {
    return new Response(
      JSON.stringify({ hasKey: false, signedIn: false, vendor: "twelvedata", live: false }),
      {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "private, no-store",
        },
      },
    );
  }
}
