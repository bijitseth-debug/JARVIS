
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Health check
    if (path === "/health") {
      if (request.method !== "GET") {
        return Response.json(
          { error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed." } },
          { status: 405 }
        );
      }

      return Response.json({
        status: "ok",
        service: "jarvis-worker",
        version: "1.0.0"
      });
    }

    // Backend routes will be implemented in later steps.
    if (path.startsWith("/api/") || path.startsWith("/auth/")) {
      return Response.json(
        {
          error: {
            code: "NOT_IMPLEMENTED",
            message: "This endpoint is not implemented yet."
          }
        },
        { status: 501 }
      );
    }

    // Serve frontend assets.
    return env.ASSETS.fetch(request);
  }
};
