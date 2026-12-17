import type { ResourceDocument } from "@oaknational/resource-document";
import { Document, Packer, Paragraph } from "docx";

import { xmlText } from "./docx-inline";
import { responseSpaceGeometry } from "./docx-layout";
import { createRenderContext } from "./docx-render";
import { renderProfile } from "./docx-section";
import { documentStyles } from "./docx-styles";
import { createRemoteImageLoader, type ImageLoader } from "./images";
import { assertExportLimits } from "./limits";

export interface DocxOptions {
  embedFigures?: boolean;
  imageLoader?: ImageLoader;
}

export async function generateDocx(
  document: ResourceDocument,
  options: DocxOptions = {},
): Promise<Uint8Array> {
  assertExportLimits(document, responseSpaceGeometry);
  const loader =
    options.embedFigures === false
      ? undefined
      : (options.imageLoader ?? createRemoteImageLoader());
  const context = createRenderContext(document.assets, loader);
  const { section, ruledTitle } = await renderProfile(document, context);
  const file = new Document({
    title: xmlText(document.metadata.title ?? "Untitled resource"),
    creator: "Oak National Academy",
    styles: documentStyles(document.language, ruledTitle),
    sections: [
      {
        ...section,
        children: section.children.length
          ? section.children
          : [new Paragraph({ style: "Normal" })],
      },
    ],
  });
  return Packer.toBuffer(file);
}
