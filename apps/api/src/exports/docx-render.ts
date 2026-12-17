import type {
  Asset,
  InlineContent,
  ResourceNode,
} from "@oaknational/resource-document";
import { Paragraph, TabStopType, type IParagraphOptions } from "docx";

import type { ImageLoader } from "./images";
import { figure, responseSpace, spacer, table } from "./docx-blocks";
import { inlineParagraphs, label, textRuns } from "./docx-inline";
import { heading, headingLevel, questionIndent, type Block } from "./docx-layout";
import {
  calloutLabel,
  isScaffold,
  keptWithFollowingContent,
  marksText,
  formattedQuestionLabel,
  questionClosing,
  questionPrompt,
  unsupportedText,
} from "./model";

interface QuestionNumbering {
  prompt: ResourceNode | undefined;
  closing: ResourceNode | undefined;
  number: string | undefined;
  marks: string | undefined;
}

export interface RenderContext {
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

export function createRenderContext(
  assets: readonly Asset[],
  loader: ImageLoader | undefined,
): RenderContext {
  return {
    assets: new Map(assets.map((asset) => [asset.id, asset])),
    loader,
    headingFloor: 0,
    parentHeading: 0,
    questionDepth: 0,
    numbering: undefined,
    inScaffold: false,
    keptWithFollowing: new Set(),
    pendingPageBreak: { value: false },
  };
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

export async function renderNodes(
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
