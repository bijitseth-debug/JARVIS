
import { handleAuthRequest } from "./auth.js";

export async function handleRequest(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Health check
  if (path === "/health") {
    if (request.method !== "GET") {
      return Response.json(
        {
          error: {
            code: "METHOD_NOT_ALLOWED",
            message: "Method not allowed."
          }
        },
        { status: 405 }
      );
    }

    return Response.json(
      {
        status: "ok",
        service: "jarvis-worker",
        version: "1.0.0"
      },
      {
        headers: {
          "Cache-Control": "no-store"
        }
      }
    );
  }

  // Authentication routes
  if (path === "/auth" || path.startsWith("/auth/")) {
    const response = await handleAuthRequest(request, env);

    if (response) {
      return response;
    }
  }

  // API routes (implemented in a later step)
  if (path === "/api" || path.startsWith("/api/")) {
    return Response.json(
      {
        error: {
          code: "NOT_IMPLEMENTED",
          message: "This endpoint is not implemented yet."
        }
      },
      {
        status: 501,
        headers: {
          "Cache-Control": "no-store"
        }
      }
    );
  }

  // Serve frontend assets
  return env.ASSETS.fetch(request);
}
