// Format-independent readings of the resource model. A second exporter must
// reproduce these decisions identically, so they do not belong in a renderer.

import { contributionIdOf, type ResourceNode } from "@oaknational/resource-document";

const calloutLabels = {
  note: "Note",
  warning: "Warning",
} as const;

const responseSpaceDefaults = { lines: 4, box: 6, grid: 6 } as const;

type QuestionNode = Extract<ResourceNode, { type: "question" }>;
type ResponseSpaceNode = Extract<ResourceNode, { type: "responseSpace" }>;

export const missingImageText = "Image unavailable in this document";

export function calloutLabel(role: keyof typeof calloutLabels): string {
  return `${calloutLabels[role]}: `;
}

/** "3" becomes "3."; a label ending in punctuation, such as "7(a)", is kept as it is. */
export function formattedQuestionLabel(node: QuestionNode): string | undefined {
  if (node.label === undefined) return undefined;
  return /[\p{L}\p{N}]$/u.test(node.label) ? `${node.label}.` : node.label;
}

export function marksText(node: QuestionNode): string | undefined {
  if (node.marks === undefined) return undefined;
  return `(${node.marks} ${node.marks === 1 ? "mark" : "marks"})`;
}

type ParagraphNode = Extract<ResourceNode, { type: "paragraph" }>;

/** The paragraph that opens a question, which carries its number. */
export function questionPrompt(node: QuestionNode): ParagraphNode | undefined {
  const first = leavesOf(node.children)[0]?.node;
  return first?.type === "paragraph" ? first : undefined;
}

/**
 * The question's last paragraph, which carries its marks. A question can open
 * with background before the instruction a pupil answers, so this is not the prompt.
 */
export function questionClosing(node: QuestionNode): ParagraphNode | undefined {
  return ownParagraphs(node.children).at(-1);
}

function ownParagraphs(nodes: readonly ResourceNode[]): ParagraphNode[] {
  return nodes.flatMap((child) => {
    if (isScaffold(child)) return [];
    if (child.type === "paragraph") return [child];
    return child.type === "section" ? ownParagraphs(child.children) : [];
  });
}

export function isScaffold(node: ResourceNode): boolean {
  return contributionIdOf(node.extensions) !== undefined;
}

export function unsupportedText(
  node: Extract<ResourceNode, { type: "unsupported" }>,
): string {
  return `Unsupported content: ${node.accessibleText ?? node.description}`;
}

export function responseSpaceUnits(node: ResponseSpaceNode): number {
  return node.lines ?? responseSpaceDefaults[node.kind];
}

/**
 * Grid columns depend on the page geometry the caller renders at, so both the
 * renderer and the output-expansion limit must derive them from the same width.
 */
export function responseSpaceLayout(
  node: ResponseSpaceNode,
  geometry: Readonly<{ width: number; cellSize: number }>,
): Readonly<{ rows: number; columns: number; units: number }> {
  const units = responseSpaceUnits(node);
  return {
    units,
    rows: node.kind === "box" ? 1 : units,
    columns:
      node.kind === "grid"
        ? Math.max(1, Math.floor(geometry.width / geometry.cellSize))
        : 1,
  };
}

/** Content a question prompt introduces, and should not be separated from. */
function introducedByPrompt(node: ResourceNode): boolean {
  return (
    node.type === "responseSpace" ||
    node.type === "table" ||
    node.type === "figure" ||
    node.type === "codeBlock"
  );
}

type Leaf = { node: ResourceNode; breakAfter: boolean };

/** A question's content in reading order through its sections, with its page breaks. */
function leavesOf(nodes: readonly ResourceNode[], leaves: Leaf[] = []): Leaf[] {
  const breakAfterLast = () => {
    const last = leaves.at(-1);
    if (last) last.breakAfter = true;
  };
  for (const node of nodes) {
    if (node.layout?.breakBefore === "page") breakAfterLast();
    if (node.type === "section") leavesOf(node.children, leaves);
    else leaves.push({ node, breakAfter: false });
    if (node.layout?.breakAfter === "page") breakAfterLast();
  }
  return leaves;
}

/**
 * An answer space never sticks to the next part, or every part of a
 * multi-part question would be held on one page.
 */
export function keptWithFollowingContent(
  question: Extract<ResourceNode, { type: "question" }>,
): ReadonlySet<ResourceNode> {
  const leaves = leavesOf(question.children);
  const kept = new Set<ResourceNode>();
  for (let index = leaves.length - 1; index >= 0; index -= 1) {
    const { node, breakAfter } = leaves[index]!;
    const next = leaves[index + 1]?.node;
    if (
      next !== undefined &&
      !breakAfter &&
      node.type !== "responseSpace" &&
      (introducedByPrompt(next) || kept.has(next))
    ) {
      kept.add(node);
    }
  }
  return kept;
}
