import { NextResponse, type NextRequest } from "next/server";

import { getCorsHeaders } from "./cors";
import { isProductionDeployment } from "./environment";

const affirmativeValues = new Set(["1", "true", "yes", "on"]);

/**
 * The unauthenticated `/dev` routes are opt-in: absent means closed, and so
 * does anything but an explicit affirmative. Coercing the string with `Boolean`
 * would open them for "0" and "false", which is the opposite of what someone
 * writing that in a production config intends.
 */
export function devRoutesEnabled(): boolean {
  if (isProductionDeployment()) {
    return false;
  }

  const configured = process.env.ENABLE_DEV_ROUTES?.trim().toLowerCase() ?? "";

  return affirmativeValues.has(configured);
}

export function devRouteNotFound(): Response {
  return new Response(null, { status: 404 });
}

export function createDevOptionsHandler(allowedMethods: string) {
  return function OPTIONS(request: NextRequest): Response {
    if (!devRoutesEnabled()) {
      return devRouteNotFound();
    }

    return new NextResponse(null, {
      headers: getCorsHeaders(request, allowedMethods),
      status: 204,
    });
  };
}
