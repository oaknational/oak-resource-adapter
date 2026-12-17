import { z } from "zod";

import { defineJob } from "../define-job";

export const retryTransformationJob = defineJob({
  kind: "transformations.retry",
  invokesModel: true,
  deadlineMs: 120_000,
  input: z.strictObject({
    adaptationId: z.uuid(),
    attemptId: z.uuid(),
    requestId: z.uuid(),
    resourceDocumentId: z.uuid(),
  }),
});
