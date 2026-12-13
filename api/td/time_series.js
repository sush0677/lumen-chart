function fail(status, error) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
}

export async function GET(request) {
  try {
    const { handleVendorHttp } = await import("../_vendor.mjs");
    return (await handleVendorHttp(request)) ?? fail(404, "not found");
  } catch {
    return fail(503, "unavailable");
  }
}
