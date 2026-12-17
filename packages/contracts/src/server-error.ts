import type { TRPCDefaultErrorShape } from "@trpc/server";

export function formatServerError({
  shape,
}: {
  shape: TRPCDefaultErrorShape;
}): TRPCDefaultErrorShape {
  if (shape.data.httpStatus < 500) return shape;
  const { code, httpStatus, path } = shape.data;
  return {
    code: shape.code,
    message: "The request could not be completed.",
    data: { code, httpStatus, ...(path === undefined ? {} : { path }) },
  };
}
