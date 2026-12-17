import type { ResourceDocument } from "@oaknational/resource-document";

import { pageProperties, type ProfileOutput } from "./docx-layout";
import { renderNodes, type RenderContext } from "./docx-render";
import { worksheetOutput } from "./docx-worksheet";

export async function renderProfile(
  document: ResourceDocument,
  context: RenderContext,
): Promise<ProfileOutput> {
  switch (document.profile) {
    case "worksheet.v0":
      return worksheetOutput(document, context);
    case "generic.v0":
      return {
        section: {
          properties: { page: pageProperties() },
          children: await renderNodes(document.content, context),
        },
        ruledTitle: true,
      };
    default:
      return assertNever(document);
  }
}

function assertNever(document: never): never {
  throw new Error(
    `Unknown document profile: ${(document as ResourceDocument).profile}`,
  );
}
