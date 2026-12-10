import type { ResourceDocument, ResourceNode } from "@oaknational/resource-document";

/** Rebuilds a sibling list with the contribution placed relative to `index`. */
type Placement = (siblings: readonly ResourceNode[], index: number) => ResourceNode[];

function hasChildren(
  node: ResourceNode,
): node is Extract<ResourceNode, { children: ResourceNode[] }> {
  return "children" in node;
}

/**
 * Beneath the instruction rather than beneath the whole task: a pupil should
 * meet the support before the space they write in.
 */
function withinChildren(
  children: readonly ResourceNode[],
  node: ResourceNode,
): ResourceNode[] {
  const responseSpace = children.findIndex((child) => child.type === "responseSpace");

  return responseSpace === -1
    ? [...children, node]
    : [...children.slice(0, responseSpace), node, ...children.slice(responseSpace)];
}

function descend(
  nodes: readonly ResourceNode[],
  targetBlockId: string,
  place: Placement,
): ResourceNode[] | undefined {
  const index = nodes.findIndex((candidate) => candidate.id === targetBlockId);

  if (index !== -1) {
    return place(nodes, index);
  }

  for (const [position, candidate] of nodes.entries()) {
    if (!hasChildren(candidate)) {
      continue;
    }

    const children = descend(candidate.children, targetBlockId, place);

    if (children !== undefined) {
      return nodes.with(position, { ...candidate, children });
    }
  }

  return undefined;
}

function place(
  document: ResourceDocument,
  targetBlockId: string,
  placement: Placement,
): ResourceDocument {
  const content = descend(document.content, targetBlockId, placement);

  if (content === undefined) {
    throw new Error(
      `Block ${JSON.stringify(targetBlockId)} is not in the document's content.`,
    );
  }

  return { ...document, content };
}

/** Copies the document with `node` immediately before its target sibling. */
export function insertBefore(
  document: ResourceDocument,
  node: ResourceNode,
  targetBlockId: string,
): ResourceDocument {
  return place(document, targetBlockId, (siblings, index) => [
    ...siblings.slice(0, index),
    node,
    ...siblings.slice(index),
  ]);
}

/**
 * Copies the document with `node` placed beneath its target, or at the end when
 * the contribution applies to the whole document.
 */
export function insertBeneath(
  document: ResourceDocument,
  node: ResourceNode,
  targetBlockId: string | undefined,
): ResourceDocument {
  if (targetBlockId === undefined) {
    return { ...document, content: [...document.content, node] };
  }

  return place(document, targetBlockId, (siblings, index) => {
    const target = siblings[index];

    return target !== undefined && hasChildren(target)
      ? siblings.with(index, {
          ...target,
          children: withinChildren(target.children, node),
        })
      : [...siblings.slice(0, index + 1), node, ...siblings.slice(index + 1)];
  });
}

const introductoryTypes: ReadonlySet<ResourceNode["type"]> = new Set([
  "heading",
  "callout",
  "paragraph",
  "figure",
]);

/**
 * Copies the document with `node` before its target's first question. Without
 * one, it goes after the heading, instructions, text and figures that open the
 * target, before the first thing a pupil works on.
 */
export function insertAfterIntroduction(
  document: ResourceDocument,
  node: ResourceNode,
  targetBlockId: string,
): ResourceDocument {
  return place(document, targetBlockId, (siblings, index) => {
    const target = siblings[index];
    if (target === undefined || !hasChildren(target)) {
      throw new Error(`Block ${JSON.stringify(targetBlockId)} has no children.`);
    }
    const firstQuestion = target.children.findIndex(
      (child) => child.type === "question",
    );
    const work =
      firstQuestion === -1
        ? target.children.findIndex((child) => !introductoryTypes.has(child.type))
        : firstQuestion;

    return siblings.with(index, {
      ...target,
      children: target.children.toSpliced(
        work === -1 ? target.children.length : work,
        0,
        node,
      ),
    });
  });
}
