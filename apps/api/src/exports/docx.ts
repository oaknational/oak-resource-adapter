import type {
  Asset,
  InlineContent,
  ResourceDocument,
  ResourceNode,
  TableCell as ResourceTableCell,
} from "@oaknational/resource-document";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeightRule,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  Tab,
  TabStopType,
  TextRun,
  WidthType,
  type IParagraphOptions,
  type IRunOptions,
} from "docx";

import { createRemoteImageLoader, type ExportImage, type ImageLoader } from "./images";
import { assertExportLimits } from "./limits";
import { readableMathText } from "./math-text";
import {
  calloutLabel,
  isScaffold,
  keptWithFollowingContent,
  marksText,
  missingImageText,
  formattedQuestionLabel,
  questionClosing,
  questionPrompt,
  responseSpaceLayout,
  unsupportedText,
} from "./model";
import { tableColumnWidths } from "./table-widths";
import {
  worksheetHeaderDistance,
  titleUnderlineParagraph,
  worksheetFooter,
  worksheetFirstPageHeader,
  worksheetHeader,
  worksheetRunningHeader,
  worksheetTitleParagraph,
} from "./worksheet-template";

type Block = Paragraph | Table;
const bodyFont = "Lexend";
const strong = { bold: true } as const;
const normalRun = {
  font: bodyFont,
  size: 28,
  bold: false,
  italics: false,
  color: "000000",
};
const normalParagraph = {
  alignment: AlignmentType.LEFT,
  spacing: { before: 0, after: 120, line: 276 },
  outlineLevel: 9,
  keepNext: false,
  keepLines: false,
};
const pageWidth = 11906;
const pageHeight = 16838;
const margin = 1134;
const contentWidth = pageWidth - margin * 2;
const contentHeight = pageHeight - margin * 2;
const worksheetTopMargin = 350;
// The footer must fit between this and the bottom margin, or Pages and Google Docs drop it on full pages.
const footerDistance = 400;
const writingLineHeight = 400;
const gridCellSize = 400;
const responseSpaceGeometry = { width: contentWidth, cellSize: gridCellSize };
const twipsPerPixel = 15;
const maxImagePixelHeight = 600;
const maxHeadingLevel = 9;
const headingSizes: Readonly<Record<number, number>> = { 1: 36, 2: 32 };
const questionIndent = 425;
const rule = { style: BorderStyle.SINGLE, size: 4, color: "777777" } as const;
const noRule = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } as const;

export interface DocxOptions {
  embedFigures?: boolean;
  imageLoader?: ImageLoader;
}

function xmlText(value: string): string {
  return Array.from(value)
    .filter((character) => {
      const code = character.codePointAt(0)!;
      return (
        code === 9 ||
        code === 10 ||
        code === 13 ||
        (code >= 32 && code <= 0xd7ff) ||
        (code >= 0xe000 && code <= 0xfffd) ||
        (code >= 0x10000 && code <= 0x10ffff)
      );
    })
    .join("");
}

function textRun(part: string, options: IRunOptions): TextRun {
  if (part === "\n") return new TextRun({ ...options, break: 1 });
  if (part === "\t") return new TextRun({ ...options, children: [new Tab()] });
  return new TextRun({ ...options, text: part });
}

function textRuns(text: string, options: IRunOptions = {}): TextRun[] {
  const parts = xmlText(text)
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .split(/([\n\t])/)
    .filter((part) => part !== "");
  return (parts.length ? parts : [""]).map((part) => textRun(part, options));
}

interface InlineParagraphOptions extends IParagraphOptions {
  /** Keep every paragraph but the last with the one after it. */
  chain?: boolean;
  /** Applies only to the first paragraph, where display maths splits the content. */
  first?: IParagraphOptions;
}

function inlineParagraphs(
  content: InlineContent,
  options: InlineParagraphOptions = {},
  runOptions: IRunOptions = {},
): Paragraph[] {
  const { chain = false, first = {}, ...paragraphOptions } = options;
  const paragraphs: IParagraphOptions[] = [];
  let runs: TextRun[] = [];
  const flush = () => {
    if (runs.length) {
      paragraphs.push({ style: "Normal", ...paragraphOptions, children: runs });
      runs = [];
    }
  };
  for (const run of content) {
    if (run.type === "math" && run.display) {
      flush();
      paragraphs.push({
        style: "Normal",
        ...paragraphOptions,
        alignment: AlignmentType.CENTER,
        children: textRuns(readableMathText(run.value), {
          ...runOptions,
          font: "Cambria",
        }),
      });
    } else if (run.type === "text") {
      runs.push(
        ...textRuns(run.text, run.strong ? { ...runOptions, ...strong } : runOptions),
      );
    } else {
      runs.push(...textRuns(readableMathText(run.value), runOptions));
    }
  }
  flush();
  return paragraphs.map(
    (paragraph, index) =>
      new Paragraph({
        ...paragraph,
        ...(index === 0 ? first : {}),
        ...(chain && index < paragraphs.length - 1 ? { keepNext: true } : {}),
      }),
  );
}

function label(text: string, options: IParagraphOptions = {}): Paragraph {
  return new Paragraph({ style: "Normal", ...options, children: textRuns(text) });
}

function captionParagraphs(
  content: InlineContent,
  options: Readonly<{ credited: boolean; keepWithFollowing: boolean }>,
): Paragraph[] {
  return inlineParagraphs(content, {
    style: "Caption",
    keepNext: options.credited || options.keepWithFollowing,
    spacing: { before: 40, after: options.credited ? 40 : 160 },
    chain: true,
  });
}

function heading(level: number): string {
  return `Heading${Math.min(Math.max(level, 1), maxHeadingLevel)}`;
}

/**
 * A model heading inside a question must sit below the heading the question
 * falls under, or Word's outline puts question content outside its task.
 * Raising rather than offsetting the level avoids outline gaps.
 */
function headingLevel(headingFloor: number, level: number): number {
  return Math.min(Math.max(headingFloor + 1, level), maxHeadingLevel);
}

function spacer(keepNext: boolean): Paragraph {
  return new Paragraph({
    style: "Normal",
    keepNext,
    spacing: { before: 0, after: 80 },
  });
}

function headingStyle(level: number, ruled = true) {
  const isRuledTitle = level === 1 && ruled;
  const isUnruledTitle = level === 1 && !ruled;
  return {
    name: `Heading ${level}`,
    basedOn: "Normal",
    next: "Normal",
    quickFormat: true,
    run: {
      font: bodyFont,
      bold: true,
      italics: false,
      color: "000000",
      size: headingSizes[level] ?? normalRun.size,
    },
    paragraph: {
      outlineLevel: level - 1,
      keepNext: true,
      keepLines: true,
      spacing: isUnruledTitle ? { before: 80, after: 0 } : { before: 240, after: 120 },
      ...(isRuledTitle
        ? {
            border: {
              bottom: {
                style: BorderStyle.SINGLE,
                size: 24,
                color: "000000",
                space: 4,
              },
            },
          }
        : {}),
    },
  };
}

function responseSpace(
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

function table(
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

async function figure(
  node: Extract<ResourceNode, { type: "figure" }>,
  context: RenderContext,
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

interface QuestionNumbering {
  prompt: ResourceNode | undefined;
  closing: ResourceNode | undefined;
  number: string | undefined;
  marks: string | undefined;
}

interface RenderContext {
  assets: ReadonlyMap<string, Asset>;
  loader: ImageLoader | undefined;
  headingFloor: number;
  parentHeading: number;
  questionDepth: number;
  numbering: QuestionNumbering | undefined;
  inScaffold: boolean;
  keptWithFollowing: ReadonlySet<ResourceNode>;
  // Shared so a break after the last child of a section reaches the next sibling.
  pendingPageBreak: { value: boolean };
}

function pageBreak(): Paragraph {
  return new Paragraph({
    style: "Normal",
    pageBreakBefore: true,
    spacing: { before: 0, after: 0 },
  });
}

function consumePageBreak(blocks: Block[], context: RenderContext): Block[] {
  if (blocks.length === 0 || !context.pendingPageBreak.value) return blocks;
  context.pendingPageBreak.value = false;
  return [pageBreak(), ...blocks];
}

async function renderNodes(
  nodes: readonly ResourceNode[],
  context: RenderContext,
): Promise<Block[]> {
  const blocks: Block[] = [];
  let currentHeading = context.parentHeading;
  for (const node of nodes) {
    if (node.layout?.breakBefore === "page") context.pendingPageBreak.value = true;
    const rendered = await renderNode(
      node,
      { ...context, parentHeading: currentHeading },
      context.keptWithFollowing.has(node),
    );
    // Containers consume the pending break at their first rendered descendant.
    blocks.push(
      ...("children" in node ? rendered : consumePageBreak(rendered, context)),
    );
    if (node.type === "heading") {
      currentHeading = headingLevel(context.headingFloor, node.level);
    }
    if (node.layout?.breakAfter === "page") context.pendingPageBreak.value = true;
  }
  return blocks;
}

function text(value: string): InlineContent {
  return [{ type: "text", text: value }];
}

function numberedContent(
  node: Extract<ResourceNode, { type: "paragraph" }>,
  numbering: QuestionNumbering,
): InlineContent {
  const number = numbering.prompt === node ? numbering.number : undefined;
  const marks = numbering.closing === node ? numbering.marks : undefined;
  return [
    ...(number === undefined ? [] : text(`${number}\t`)),
    ...node.content,
    ...(marks === undefined ? [] : text(` ${marks}`)),
  ];
}

function numberedIndent(context: RenderContext): IParagraphOptions {
  const left = context.questionDepth * questionIndent;
  return {
    indent: { left, hanging: questionIndent },
    // Word treats a hanging indent as a tab stop; other renderers need it set.
    tabStops: [{ type: TabStopType.LEFT, position: left }],
    spacing: { before: 240 },
  };
}

function lastLeaf(node: ResourceNode): ResourceNode {
  const last = node.type === "section" ? node.children.at(-1) : undefined;
  return last === undefined ? node : lastLeaf(last);
}

/** Separates one scaffold's box from the next, which Word would otherwise merge. */
async function scaffold(
  node: ResourceNode,
  context: RenderContext,
  keepWithFollowingContent: boolean,
): Promise<Block[]> {
  const blocks = await renderNode(
    node,
    { ...context, inScaffold: true },
    keepWithFollowingContent,
  );
  const leaf = lastLeaf(node);
  const keepNext =
    leaf.layout?.keepWithNext ??
    (leaf === node ? keepWithFollowingContent : context.keptWithFollowing.has(leaf));
  return blocks.length ? [...blocks, spacer(keepNext)] : blocks;
}

function definitionEntries(
  node: Extract<ResourceNode, { type: "definitionList" }>,
  context: RenderContext,
  paragraphOptions: IParagraphOptions,
): Paragraph[] {
  const keepNext = paragraphOptions.keepNext ?? false;
  const left = context.questionDepth * questionIndent;
  if (context.inScaffold) {
    return node.entries.flatMap((entry) => [
      ...inlineParagraphs(
        [
          ...entry.term.map((run) =>
            run.type === "text" ? { ...run, strong: true as const } : run,
          ),
          ...(entry.definition ? [...text(" – "), ...entry.definition] : []),
        ],
        { ...paragraphOptions, keepNext: keepNext || Boolean(entry.example) },
      ),
      ...(entry.example
        ? inlineParagraphs([...text("Example: "), ...entry.example], paragraphOptions)
        : []),
    ]);
  }
  return node.entries.flatMap((entry) => [
    ...inlineParagraphs(
      entry.term,
      {
        ...paragraphOptions,
        keepNext: keepNext || Boolean(entry.definition || entry.example),
      },
      { bold: true },
    ),
    ...(entry.definition
      ? inlineParagraphs(entry.definition, {
          ...paragraphOptions,
          indent: { left: left + 240 },
        })
      : []),
    ...(entry.example
      ? inlineParagraphs([...text("Example: "), ...entry.example], {
          ...paragraphOptions,
          indent: { left: left + 240 },
        })
      : []),
  ]);
}

function paragraph(
  node: Extract<ResourceNode, { type: "paragraph" }>,
  context: RenderContext,
  paragraphOptions: IParagraphOptions,
): Paragraph[] {
  const { numbering } = context;
  if (numbering === undefined) return inlineParagraphs(node.content, paragraphOptions);
  const numbered = numbering.prompt === node && numbering.number !== undefined;
  const marked = numbering.closing === node && numbering.marks !== undefined;
  return inlineParagraphs(numberedContent(node, numbering), {
    ...paragraphOptions,
    // Display maths splits the paragraph; the number and marks stay with it.
    chain: numbered || marked,
    ...(numbered ? { first: numberedIndent(context) } : {}),
  });
}

async function question(
  node: Extract<ResourceNode, { type: "question" }>,
  context: RenderContext,
): Promise<Block[]> {
  const numbering: QuestionNumbering = {
    prompt: questionPrompt(node),
    closing: questionClosing(node),
    number: formattedQuestionLabel(node),
    marks: marksText(node),
  };
  const inner: RenderContext = {
    ...context,
    headingFloor: context.parentHeading,
    questionDepth: context.questionDepth + 1,
    numbering,
    keptWithFollowing: keptWithFollowingContent(node),
  };
  const numberText = [
    numbering.prompt === undefined ? numbering.number : undefined,
    numbering.closing === undefined ? numbering.marks : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  const standalone = numberText
    ? consumePageBreak(
        [
          new Paragraph({
            style: context.inScaffold ? "Scaffold" : "Normal",
            keepNext: true,
            ...numberedIndent(inner),
            children: textRuns(numberText),
          }),
        ],
        context,
      )
    : [];
  return [...standalone, ...(await renderNodes(node.children, inner))];
}

async function renderNode(
  node: ResourceNode,
  context: RenderContext,
  keepWithFollowingContent = false,
): Promise<Block[]> {
  if (!context.inScaffold && isScaffold(node))
    return scaffold(node, context, keepWithFollowingContent);
  const keepNext = node.layout?.keepWithNext ?? keepWithFollowingContent;
  const paragraphOptions: IParagraphOptions = {
    keepLines: node.layout?.keepTogether ?? false,
    keepNext,
    ...(context.questionDepth > 0
      ? { indent: { left: context.questionDepth * questionIndent } }
      : {}),
    ...(context.inScaffold ? { style: "Scaffold" } : {}),
  };
  switch (node.type) {
    case "section":
    case "task":
      return renderNodes(node.children, context);
    case "heading":
      return inlineParagraphs(node.content, {
        ...paragraphOptions,
        style: heading(headingLevel(context.headingFloor, node.level)),
        keepNext: true,
      });
    case "paragraph":
      return paragraph(node, context, paragraphOptions);
    case "callout":
      if (node.role === "learning-objective") return [];
      if (node.role === "instruction")
        return inlineParagraphs(node.content, paragraphOptions);
      return inlineParagraphs([...text(calloutLabel(node.role)), ...node.content], {
        ...paragraphOptions,
        style: "Callout",
      });
    case "question":
      return question(node, context);
    case "definitionList":
      return [
        ...(node.lead
          ? inlineParagraphs(node.lead, { ...paragraphOptions, keepNext: true })
          : []),
        ...definitionEntries(node, context, paragraphOptions),
      ];
    case "responseSpace":
      return responseSpace(node, keepNext);
    case "figure":
      return figure(node, context, { keepNext });
    case "table":
      return table(node, {
        keepNext,
        keepLines: node.layout?.keepTogether ?? false,
      });
    case "codeBlock":
      return [
        new Paragraph({
          ...paragraphOptions,
          style: "CodeBlock",
          children: textRuns(node.source, { font: "Courier New" }),
        }),
      ];
    case "unsupported":
      return [
        label(unsupportedText(node), {
          ...paragraphOptions,
          style: "ExportNote",
        }),
      ];
    default:
      return assertNever(node);
  }
}

function assertNever(node: never): never {
  throw new Error(`Unknown resource node: ${String(node)}`);
}

function withWorksheetTemplate(
  blocks: Block[],
  document: Extract<ResourceDocument, { profile: "worksheet.v0" }>,
): Block[] {
  const header = worksheetHeader(contentWidth);
  const underline = titleUnderlineParagraph(contentWidth);
  const first = document.content[0];
  const [renderedTitle, ...rest] = blocks;
  if (first?.type === "heading" && first.level === 1 && renderedTitle) {
    return [header, renderedTitle, underline, ...rest];
  }
  return [
    header,
    worksheetTitleParagraph(xmlText(document.metadata.title)),
    underline,
    ...blocks,
  ];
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
  const children = await renderNodes(document.content, {
    assets: new Map(document.assets.map((asset) => [asset.id, asset])),
    loader,
    headingFloor: 0,
    parentHeading: 0,
    questionDepth: 0,
    numbering: undefined,
    inScaffold: false,
    keptWithFollowing: new Set(),
    pendingPageBreak: { value: false },
  });
  const worksheet = document.profile === "worksheet.v0" ? document : undefined;
  const body = worksheet ? withWorksheetTemplate(children, worksheet) : children;
  const file = new Document({
    title: xmlText(document.metadata.title ?? "Untitled resource"),
    creator: "Oak National Academy",
    styles: {
      default: {
        document: {
          run: { ...normalRun, language: { value: document.language } },
          paragraph: normalParagraph,
        },
        heading1: headingStyle(1, document.profile !== "worksheet.v0"),
        heading2: headingStyle(2),
        heading3: headingStyle(3),
        heading4: headingStyle(4),
        heading5: headingStyle(5),
        heading6: headingStyle(6),
      },
      paragraphStyles: [
        // Importers need a concrete base style, not just document defaults.
        {
          id: "Normal",
          name: "Normal",
          next: "Normal",
          quickFormat: true,
          run: normalRun,
          paragraph: normalParagraph,
        },
        ...[7, 8, 9].map((level) => ({ id: heading(level), ...headingStyle(level) })),
        {
          id: "Scaffold",
          name: "Scaffold",
          basedOn: "Normal",
          run: { size: 24, color: "505050" },
          paragraph: {
            spacing: { before: 0, after: 80 },
            shading: { fill: "F2F2F2" },
            border: {
              top: { ...rule, space: 4 },
              bottom: { ...rule, space: 4 },
              left: { ...rule, space: 4 },
              right: { ...rule, space: 4 },
            },
          },
        },
        {
          id: "Callout",
          name: "Callout",
          basedOn: "Normal",
          paragraph: {
            shading: { fill: "F2F2F2" },
            border: { left: rule },
          },
        },
        {
          id: "MissingImage",
          name: "Missing image",
          basedOn: "Normal",
          run: { size: 20, color: "555555" },
          paragraph: {
            alignment: AlignmentType.CENTER,
            keepLines: true,
            spacing: { before: 240, after: 240, line: 276 },
            shading: { fill: "F2F2F2" },
            border: {
              top: { ...rule, style: BorderStyle.DASHED, space: 10 },
              bottom: { ...rule, style: BorderStyle.DASHED, space: 10 },
              left: { ...rule, style: BorderStyle.DASHED, space: 10 },
              right: { ...rule, style: BorderStyle.DASHED, space: 10 },
            },
          },
        },
        {
          id: "ExportNote",
          name: "Export note",
          basedOn: "Normal",
          run: { italics: true },
        },
        {
          id: "CodeBlock",
          name: "Code block",
          basedOn: "Normal",
          run: { font: "Courier New", size: 20 },
        },
        {
          id: "Caption",
          name: "Caption",
          basedOn: "Normal",
          run: {
            font: bodyFont,
            bold: false,
            italics: true,
            size: 20,
            color: "555555",
          },
          paragraph: {
            spacing: { before: 40, after: 160, line: 240 },
            keepLines: true,
          },
        },
        {
          id: "ImageCredit",
          name: "Image credit",
          basedOn: "Normal",
          run: {
            font: bodyFont,
            bold: false,
            italics: false,
            size: 18,
            color: "666666",
          },
          paragraph: { spacing: { before: 0, after: 160, line: 240 }, keepLines: true },
        },
      ],
    },
    sections: [
      {
        properties: {
          ...(worksheet ? { titlePage: true } : {}),
          page: {
            size: { width: pageWidth, height: pageHeight },
            margin: {
              top: worksheet ? worksheetTopMargin : margin,
              bottom: margin,
              left: margin,
              right: margin,
              ...(worksheet
                ? { header: worksheetHeaderDistance, footer: footerDistance }
                : {}),
            },
          },
        },
        ...(worksheet
          ? {
              headers: {
                default: worksheetRunningHeader(
                  xmlText(worksheet.metadata.title),
                  contentWidth,
                ),
                first: worksheetFirstPageHeader(),
              },
              footers: {
                default: worksheetFooter(contentWidth),
                first: worksheetFooter(contentWidth),
              },
            }
          : {}),
        children: body.length ? body : [new Paragraph({ style: "Normal" })],
      },
    ],
  });
  return Packer.toBuffer(file);
}
