import type { InlineContent, ResourceDocument } from "@oaknational/resource-document";

import { xmlText } from "./docx-inline";
import {
  pageProperties,
  type Block,
  type ProfileOutput,
  type SectionOptions,
} from "./docx-layout";
import { renderNodes, type RenderContext } from "./docx-render";
import { readableMathText } from "./math-text";
import {
  titleUnderlineParagraph,
  worksheetFirstPageHeader,
  worksheetFooter,
  worksheetHeader,
  worksheetHeaderDistance,
  worksheetRunningHeader,
  worksheetTitleParagraph,
} from "./worksheet-template";

const worksheetTopMargin = 350;
// The footer must fit between this and the bottom margin, or Pages and Google Docs drop it on full pages.
const footerDistance = 400;

type WorksheetDocument = Extract<ResourceDocument, { profile: "worksheet.v0" }>;

function leadingTitle(document: WorksheetDocument) {
  const first = document.content[0];
  return first?.type === "heading" && first.level === 1 ? first : undefined;
}

function readableText(content: InlineContent): string {
  return content
    .map((run) => (run.type === "math" ? readableMathText(run.value) : run.text))
    .join("")
    .trim();
}

function worksheetTitle(document: WorksheetDocument): string {
  const title = leadingTitle(document);
  return xmlText(title ? readableText(title.content) : document.metadata.title);
}

async function renderWorksheetBody(
  document: WorksheetDocument,
  context: RenderContext,
): Promise<Block[]> {
  const title = leadingTitle(document);
  // A title can render as several blocks (page break, display maths); the underline follows all of them.
  const titleBlocks = title
    ? await renderNodes([title], context)
    : [worksheetTitleParagraph(worksheetTitle(document))];
  const rest = await renderNodes(document.content.slice(title ? 1 : 0), {
    ...context,
    // The title, rendered or generated, is Heading 1; question headings sit below it.
    parentHeading: 1,
  });
  return [worksheetHeader(), ...titleBlocks, titleUnderlineParagraph(), ...rest];
}

export async function worksheetOutput(
  document: WorksheetDocument,
  context: RenderContext,
): Promise<ProfileOutput> {
  const section: SectionOptions = {
    properties: {
      titlePage: true,
      page: pageProperties({
        top: worksheetTopMargin,
        header: worksheetHeaderDistance,
        footer: footerDistance,
      }),
    },
    headers: {
      default: worksheetRunningHeader(worksheetTitle(document)),
      first: worksheetFirstPageHeader(),
    },
    footers: {
      default: worksheetFooter(),
      first: worksheetFooter(),
    },
    children: await renderWorksheetBody(document, context),
  };
  // The underline paragraph under the title draws the rule.
  return { section, ruledTitle: false };
}
