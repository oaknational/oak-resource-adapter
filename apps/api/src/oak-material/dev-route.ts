import {
  CurriculumError,
  type LessonIdentity,
} from "@oaknational/resource-adapter-curriculum";
import { oakMaterialRequestSchema } from "@oaknational/resource-adapter-dev-api-contracts";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

import { getCorsHeaders } from "../cors";
import {
  createDevOptionsHandler,
  devRouteNotFound,
  devRoutesEnabled,
} from "../dev-routes";

const allowedMethods = "POST, OPTIONS";

function errorResponse(error: unknown, headers: HeadersInit): Response {
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      { error: "The lesson material request is invalid." },
      { headers, status: 400 },
    );
  }
  if (error instanceof CurriculumError) {
    return NextResponse.json(
      { code: error.code, error: error.message },
      { headers, status: error.code === "not-found" ? 404 : 502 },
    );
  }
  return NextResponse.json(
    { error: "The lesson material could not be read." },
    { headers, status: 500 },
  );
}

/** The handlers for a `/dev` route that reads something about one lesson. */
export function createDevLessonRoute(
  read: (identity: LessonIdentity) => Promise<unknown>,
) {
  return {
    OPTIONS: createDevOptionsHandler(allowedMethods),
    async POST(request: NextRequest): Promise<Response> {
      if (!devRoutesEnabled()) {
        return devRouteNotFound();
      }
      const headers = getCorsHeaders(request, allowedMethods);
      try {
        const { lesson } = oakMaterialRequestSchema.parse(await request.json());
        return NextResponse.json(await read(lesson), { headers });
      } catch (error) {
        return errorResponse(error, headers);
      }
    },
  };
}
