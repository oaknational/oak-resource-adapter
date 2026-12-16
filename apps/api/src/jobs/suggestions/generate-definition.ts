import { z } from "zod";

import { defineJob } from "../define-job";
import { registeredSuggestionFlowIds } from "../../suggestions/flow-ids";

export const generateSuggestionsJob = defineJob({
  kind: "suggestions.generate",
  invokesModel: true,
  deadlineMs: 120_000,
  input: z.strictObject({
    adaptationId: z.uuid(),
    flowId: z.enum(registeredSuggestionFlowIds),
    resourceDocumentId: z.uuid(),
  }),
});
