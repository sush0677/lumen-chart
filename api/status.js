function statusFallback() {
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

export async function GET(request) {
  try {
    const { handleVendorHttp } = await import("./_vendor.mjs");
    return (await handleVendorHttp(request)) ?? statusFallback();
  } catch {
    return statusFallback();
  }
}
