import {
  getResourceNodesByType,
  getResourceNodeById,
} from "@oaknational/resource-document";
import { originalResourceDocuments } from "@oaknational/resource-adapter-original-resource-documents";
import { beforeAll, describe, expect, it } from "vitest";

import type {
  QuestionNode,
  ResourceDocument,
  ResourceNode,
} from "@oaknational/resource-document";

import { insertAfterIntroduction, insertBefore, insertBeneath } from "./place";

let worksheet: ResourceDocument;
let question: QuestionNode;

const scaffold: ResourceNode = {
  id: "scaffold-1",
  type: "definitionList",
  entries: [{ term: [{ type: "text", text: "perspective" }] }],
};

beforeAll(async () => {
  worksheet = await originalResourceDocuments.get({
    source: "oak",
    lessonSlug: "the-river-nile",
    programmeSlug: "history-primary-ks2",
    resourceType: "worksheet",
  });
  const first = getResourceNodesByType(worksheet, "question").find((node) =>
    node.children.some((child) => child.type === "responseSpace"),
  );
  if (first === undefined) {
    throw new Error("The fixture has no question with a response space.");
  }
  question = first;
});

describe("insertBeneath", () => {
  it("appends to the document when the change has no target", () => {
    const placed = insertBeneath(worksheet, scaffold, undefined);

    expect(placed.content.at(-1)).toBe(scaffold);
    expect(placed.content).toHaveLength(worksheet.content.length + 1);
  });

  it("leaves the document it was given untouched", () => {
    insertBeneath(worksheet, scaffold, question.id);

    expect(getResourceNodeById(worksheet, "scaffold-1")).toBeUndefined();
  });

  it("places the scaffold inside its target, before the space a pupil writes in", () => {
    const placed = insertBeneath(worksheet, scaffold, question.id);
    const children =
      getResourceNodesByType(placed, "question").find((node) => node.id === question.id)
        ?.children ?? [];
    const responseSpace = children.findIndex((node) => node.type === "responseSpace");

    expect(children.indexOf(scaffold)).toBeGreaterThanOrEqual(0);
    expect(children.indexOf(scaffold)).toBeLessThan(responseSpace);
  });

  it("places it at the end of a target with nothing to write in", () => {
    const heading = {
      id: "heading-1",
      type: "heading" as const,
      level: 2,
      content: [{ type: "text" as const, text: "Task" }],
    };
    const document = {
      ...worksheet,
      content: [{ id: "section-1", type: "section" as const, children: [heading] }],
    };

    const placed = insertBeneath(document, scaffold, "section-1");
    const children =
      placed.content.find((node) => node.type === "section")?.type === "section"
        ? (placed.content[0] as { children: readonly ResourceNode[] }).children
        : [];

    expect(children.at(-1)).toBe(scaffold);
  });

  it("places it after a target that holds no children of its own", () => {
    const paragraph = {
      id: "paragraph-1",
      type: "paragraph" as const,
      content: [{ type: "text" as const, text: "Read the extract." }],
    };
    const document = { ...worksheet, content: [paragraph, question] };

    const placed = insertBeneath(document, scaffold, "paragraph-1");

    expect(placed.content[1]).toBe(scaffold);
  });

  it("finds a target nested inside another node", () => {
    const document = {
      ...worksheet,
      content: [{ id: "section-1", type: "section" as const, children: [question] }],
    };

    const placed = insertBeneath(document, scaffold, question.id);

    expect(getResourceNodeById(placed, "scaffold-1")).toBe(scaffold);
    expect(placed.content).toHaveLength(1);
  });

  it("refuses a target the document does not contain", () => {
    expect(() => insertBeneath(worksheet, scaffold, "not-a-node")).toThrow(
      /not in the document's content/,
    );
  });
});

describe("insertBefore", () => {
  it("places a contribution immediately before a top-level target", () => {
    const placed = insertBefore(worksheet, scaffold, "task-b");
    const targetIndex = placed.content.findIndex((node) => node.id === "task-b");

    expect(placed.content[targetIndex - 1]).toBe(scaffold);
  });

  it("places a contribution before a nested target in the same parent", () => {
    const document = {
      ...worksheet,
      content: [{ id: "section-1", type: "section" as const, children: [question] }],
    };

    const placed = insertBefore(document, scaffold, question.id);
    const section = placed.content[0];

    expect(section?.type).toBe("section");
    expect(section?.type === "section" ? section.children : []).toEqual([
      scaffold,
      question,
    ]);
  });

  it("leaves the document it was given untouched", () => {
    insertBefore(worksheet, scaffold, question.id);

    expect(getResourceNodeById(worksheet, "scaffold-1")).toBeUndefined();
  });

  it("refuses a target the document does not contain", () => {
    expect(() => insertBefore(worksheet, scaffold, "not-a-node")).toThrow(
      /not in the document's content/,
    );
  });
});

describe("insertAfterIntroduction", () => {
  const heading: ResourceNode = {
    id: "task-heading",
    type: "heading",
    level: 2,
    content: [{ type: "text", text: "Task A" }],
  };
  const instruction: ResourceNode = {
    id: "instruction",
    type: "callout",
    role: "instruction",
    content: [{ type: "text", text: "Answer the following questions." }],
  };

  function taskWith(children: ResourceNode[]): ResourceDocument {
    return { ...worksheet, content: [{ id: "task", type: "task", children }] };
  }

  it("places the node after the task's instructions, before its first question", () => {
    const placed = insertAfterIntroduction(
      taskWith([heading, instruction, question, question]),
      scaffold,
      "task",
    );

    expect(getResourceNodeById(placed, "task")).toMatchObject({
      children: [heading, instruction, scaffold, question, question],
    });
  });

  it("keeps reference material that comes before the first question with the instructions", () => {
    const grid: ResourceNode = {
      id: "letter-grid",
      type: "table",
      role: "reference",
      rows: [[{ kind: "content", content: [{ type: "text", text: "A" }] }]],
    };
    const placed = insertAfterIntroduction(
      taskWith([heading, instruction, grid, question]),
      scaffold,
      "task",
    );

    expect(getResourceNodeById(placed, "task")).toMatchObject({
      children: [heading, instruction, grid, scaffold, question],
    });
  });

  it("ends a target that holds only introduction", () => {
    const placed = insertAfterIntroduction(
      taskWith([heading, instruction]),
      scaffold,
      "task",
    );

    expect(getResourceNodeById(placed, "task")).toMatchObject({
      children: [heading, instruction, scaffold],
    });
  });

  it("refuses a target that holds no children", () => {
    expect(() =>
      insertAfterIntroduction(taskWith([heading]), scaffold, "task-heading"),
    ).toThrow(/has no children/);
  });
});
