import type {
  Asset,
  ResourceNode,
  TableCell as ResourceTableCell,
} from "@oaknational/resource-document";
import {
  HeightRule,
  ImageRun,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

import {
  contentHeight,
  contentWidth,
  gridCellSize,
  maxImagePixelHeight,
  noRule,
  rule,
  twipsPerPixel,
  writingLineHeight,
  type Block,
} from "./docx-layout";
import {
  captionParagraphs,
  inlineParagraphs,
  label,
  textRuns,
  xmlText,
} from "./docx-inline";
import type { ExportImage, ImageLoader } from "./images";
import { missingImageText, responseSpaceLayout } from "./model";
import { tableColumnWidths } from "./table-widths";

export function spacer(keepNext: boolean): Paragraph {
  return new Paragraph({
    style: "Normal",
    keepNext,
    spacing: { before: 0, after: 80 },
  });
}

export function responseSpace(
  node: Extract<ResourceNode, { type: "responseSpace" }>,
  keepNext: boolean,
): Block[] {
  const width =
    node.layout?.preferredWidth === "half"
      ? Math.floor(contentWidth / 2)
      : contentWidth;
  const { rows, columns, units } = responseSpaceLayout(node, {
    width,
    cellSize: gridCellSize,
  });
  const tableWidth = node.kind === "grid" ? columns * gridCellSize : width;
  return [
    new Table({
      width: { size: tableWidth, type: WidthType.DXA },
      columnWidths: Array.from({ length: columns }, () => tableWidth / columns),
      layout: TableLayoutType.FIXED,
      borders: {
        top: node.kind === "lines" ? noRule : rule,
        bottom: rule,
        left: node.kind === "lines" ? noRule : rule,
        right: node.kind === "lines" ? noRule : rule,
        insideHorizontal: rule,
        insideVertical: node.kind === "grid" ? rule : noRule,
      },
      rows: Array.from(
        { length: rows },
        (_, rowIndex) =>
          new TableRow({
            cantSplit: true,
            height: {
              value:
                node.kind === "box"
                  ? // An unsplittable row taller than the page cannot be laid out.
                    Math.min(units * writingLineHeight, contentHeight)
                  : gridCellSize,
              rule: HeightRule.ATLEAST,
            },
            children: Array.from(
              { length: columns },
              () =>
                new TableCell({
                  margins: { top: 0, bottom: 0, left: 40, right: 40 },
                  children: [
                    new Paragraph({
                      style: "Normal",
                      keepNext: keepNext && rowIndex === rows - 1,
                      spacing: { before: 0, after: 0 },
                      children: [],
                    }),
                  ],
                }),
            ),
          }),
      ),
    }),
    spacer(keepNext),
  ];
}

function cellContent(
  cell: ResourceTableCell,
  isHeader: boolean,
  keepNext: boolean,
): Paragraph[] {
  switch (cell.kind) {
    case "content":
      return inlineParagraphs(cell.content, { keepNext }, { bold: isHeader });
    case "answer":
    case "empty":
      return [new Paragraph({ style: "Normal", keepNext })];
  }
}

export function table(
  node: Extract<ResourceNode, { type: "table" }>,
  options: Readonly<{ keepNext: boolean; keepLines: boolean }>,
): Block[] {
  const rows = [...(node.header ? [node.header] : []), ...node.rows];
  const columnWidths = tableColumnWidths(rows, contentWidth);
  return [
    new Table({
      width: { size: contentWidth, type: WidthType.DXA },
      columnWidths,
      layout: TableLayoutType.FIXED,
      rows: rows.map(
        (row, index) =>
          new TableRow({
            tableHeader: Boolean(node.header) && index === 0,
            cantSplit: options.keepLines,
            height: { value: writingLineHeight, rule: HeightRule.ATLEAST },
            children: row.map(
              (cell, column) =>
                new TableCell({
                  width: { size: columnWidths[column]!, type: WidthType.DXA },
                  margins: { left: 100, right: 100 },
                  children: cellContent(
                    cell,
                    Boolean(node.header) && index === 0,
                    options.keepNext && index === rows.length - 1,
                  ),
                }),
            ),
          }),
      ),
    }),
    spacer(options.keepNext),
  ];
}

function imageParagraph(
  node: Extract<ResourceNode, { type: "figure" }>,
  image: ExportImage,
  alternativeText: string,
  keepNext: boolean,
): Paragraph {
  const maxWidth =
    (node.layout?.preferredWidth === "half" ? contentWidth / 2 : contentWidth) /
    twipsPerPixel;
  const scale = Math.min(1, maxWidth / image.width, maxImagePixelHeight / image.height);
  return new Paragraph({
    style: "Normal",
    keepNext,
    children: [
      new ImageRun({
        data: image.data,
        type: image.type,
        transformation: {
          width: Math.max(1, Math.round(image.width * scale)),
          height: Math.max(1, Math.round(image.height * scale)),
        },
        altText: { name: "Figure", title: "", description: xmlText(alternativeText) },
      }),
    ],
  });
}

function placeholderParagraph(
  node: Extract<ResourceNode, { type: "figure" }>,
  alternativeText: string | undefined,
  keepNext: boolean,
): Paragraph {
  return new Paragraph({
    style: "MissingImage",
    keepNext,
    ...(node.layout?.preferredWidth === "half"
      ? { indent: { right: Math.floor(contentWidth / 2) } }
      : {}),
    children: [
      ...textRuns(missingImageText, { bold: true }),
      ...(alternativeText === undefined
        ? []
        : [new TextRun({ break: 1 }), ...textRuns(alternativeText)]),
    ],
  });
}

export async function figure(
  node: Extract<ResourceNode, { type: "figure" }>,
  context: Readonly<{
    assets: ReadonlyMap<string, Asset>;
    loader: ImageLoader | undefined;
  }>,
  options: Readonly<{ keepNext: boolean }>,
): Promise<Block[]> {
  const asset = context.assets.get(node.assetId);
  const keepWithFollowing = options.keepNext;
  // The library has no decorative-image flag; omit decoration rather than inventing alt text.
  if (asset?.alternative.kind === "decorative") {
    return node.caption
      ? captionParagraphs(node.caption, { credited: false, keepWithFollowing })
      : [];
  }
  const image =
    asset?.alternative.kind === "text" && context.loader
      ? await context.loader(asset).catch(() => undefined)
      : undefined;
  const credited = Boolean(asset?.credit);
  const alternativeText =
    asset?.alternative.kind === "text" ? asset.alternative.text : undefined;
  // The figure's own group holds together whatever the external hint asks for.
  const keepNext = Boolean(node.caption) || credited || keepWithFollowing;
  const blocks: Block[] = [
    image && alternativeText !== undefined
      ? imageParagraph(node, image, alternativeText, keepNext)
      : placeholderParagraph(node, alternativeText, keepNext),
  ];
  if (node.caption)
    blocks.push(...captionParagraphs(node.caption, { credited, keepWithFollowing }));
  if (asset?.credit)
    blocks.push(
      label(`Credit: ${asset.credit}`, {
        style: "ImageCredit",
        keepNext: keepWithFollowing,
      }),
    );
  return blocks;
}
