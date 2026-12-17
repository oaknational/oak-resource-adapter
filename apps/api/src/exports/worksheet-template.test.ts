import { describe, expect, it } from "vitest";

import { generateDocx } from "./docx";
import {
  documentWith,
  enabled,
  attributes,
  find,
  inline,
  one,
  paragraph,
  paragraphStyle,
  setupDocxTests,
  text,
  unpack,
  worksheetWith,
  type XmlNode,
} from "./docx.test-support";

setupDocxTests();

const body = paragraph("body", "Show your working.");
const heading = (value: string) => ({
  id: "title",
  type: "heading" as const,
  level: 1,
  content: inline(value),
});

const header = "Name:Worksheet";
const blocks = (nodes: XmlNode[]) =>
  nodes.filter((node) => "w:p" in node || "w:tbl" in node);
const drawings = (nodes: XmlNode[]) =>
  nodes.map((node) => find([node], "w:drawing").length);

async function exported(document: Parameters<typeof generateDocx>[0]) {
  const unpacked = unpack(await generateDocx(document, { embedFigures: false }));
  const footers = Object.keys(unpacked.files).filter((name) =>
    /word\/footer\d*\.xml$/.test(name),
  );
  return { ...unpacked, footers, blocks: blocks(unpacked.body) };
}

describe("worksheet template", () => {
  it("puts the header first and the underline directly under the title", async () => {
    const { blocks } = await exported(
      worksheetWith([heading("Equations"), body], "Metadata title"),
    );
    expect(blocks.map(text)).toEqual([header, "Equations", "", "Show your working."]);
    expect(drawings(blocks)).toEqual([1, 0, 1, 0]);
  });

  it("reuses an existing level-1 heading without adding the metadata title", async () => {
    const { blocks } = await exported(
      worksheetWith([heading("Equations"), body], "Metadata title"),
    );
    const texts = blocks.map(text);
    expect(texts.filter((value) => value === "Equations")).toHaveLength(1);
    expect(texts).not.toContain("Metadata title");
    expect(paragraphStyle(blocks[1]!)).toBe("Heading1");
  });

  it("puts the underline after every block of a title that contains display maths", async () => {
    const title = {
      ...heading("Before"),
      content: [
        { type: "text" as const, text: "Before " },
        { type: "math" as const, value: "x^2", display: true },
        { type: "text" as const, text: " after" },
      ],
    };
    const { blocks } = await exported(worksheetWith([title, body], "Metadata title"));
    const underline = blocks.findIndex(
      (block) => drawings([block])[0] === 1 && block !== blocks[0],
    );
    expect(underline).toBeGreaterThan(2);
    expect(blocks.slice(underline + 1).map(text)).toEqual(["Show your working."]);
  });

  it("places the underline after the page break that precedes a title", async () => {
    const title = { ...heading("Equations"), layout: { breakBefore: "page" as const } };
    const { blocks } = await exported(worksheetWith([title, body], "Metadata title"));
    expect(blocks.map(text)).toEqual([
      header,
      "",
      "Equations",
      "",
      "Show your working.",
    ]);
  });

  it("carries a page break after the title to the content below the underline", async () => {
    const title = { ...heading("Equations"), layout: { breakAfter: "page" as const } };
    const { blocks } = await exported(worksheetWith([title, body], "Metadata title"));
    expect(blocks.map(text)).toEqual([
      header,
      "Equations",
      "",
      "",
      "Show your working.",
    ]);
    expect(drawings(blocks)).toEqual([1, 0, 1, 0, 0]);
    expect(blocks.map((block) => enabled([block], "w:pageBreakBefore").length)).toEqual(
      [0, 0, 0, 1, 0],
    );
  });

  it("keeps a heading inside a question below the worksheet title", async () => {
    const question = {
      id: "question",
      type: "question" as const,
      children: [{ ...heading("Part A"), id: "part" }, body],
    };
    const { blocks } = await exported(
      worksheetWith([heading("Equations"), question], "Metadata title"),
    );
    const styleOf = (value: string) =>
      paragraphStyle(blocks.find((block) => text(block) === value)!);
    expect(styleOf("Equations")).toBe("Heading1");
    expect(styleOf("Part A")).toBe("Heading2");
  });

  it("adds the metadata title as Heading 1 when there is no leading heading", async () => {
    const { blocks } = await exported(worksheetWith([body], "Metadata title"));
    expect(blocks.map(text)).toEqual([
      header,
      "Metadata title",
      "",
      "Show your working.",
    ]);
    expect(paragraphStyle(blocks[1]!)).toBe("Heading1");
    expect(drawings(blocks)).toEqual([1, 0, 1, 0]);
  });

  it("uses the leading heading, not the metadata title, in the running header", async () => {
    const { part, files } = await exported(
      worksheetWith([heading("Equations"), body], "Metadata title"),
    );
    const running = Object.keys(files)
      .filter((name) => /word\/header\d*\.xml$/.test(name))
      .map((name) => part(name).map(text).join(""))
      .filter(Boolean);
    expect(running).toEqual(["Equations\tWorksheet"]);
  });

  it("shows maths in the running header as it appears in the title", async () => {
    const title = {
      ...heading("Calculate"),
      content: [
        { type: "text" as const, text: "Calculate " },
        { type: "math" as const, value: "3 \\times 4", display: false },
      ],
    };
    const { part, files, blocks } = await exported(
      worksheetWith([title, body], "Metadata title"),
    );
    const running = Object.keys(files)
      .filter((name) => /word\/header\d*\.xml$/.test(name))
      .map((name) => part(name).map(text).join(""))
      .filter(Boolean);
    expect(text(blocks[1]!)).toBe("Calculate 3 × 4");
    expect(running).toEqual(["Calculate 3 × 4\tWorksheet"]);
  });

  it("keeps question headings below a metadata-title Heading 1", async () => {
    const question = {
      id: "q1",
      type: "question" as const,
      children: [{ ...heading("Inside question"), id: "inner" }, body],
    };
    const { blocks } = await exported(worksheetWith([question], "Metadata title"));
    const styleOf = (value: string) =>
      paragraphStyle(blocks.find((block) => text(block) === value)!);
    expect(styleOf("Metadata title")).toBe("Heading1");
    expect(styleOf("Inside question")).toBe("Heading2");
  });

  it("shows the running header after page one and the licence, page number and logo on every page", async () => {
    const {
      part,
      files,
      body: xml,
    } = await exported(worksheetWith([body], "Metadata title"));
    expect(find(xml, "w:titlePg")).toHaveLength(1);
    const partsNamed = (kind: string) =>
      Object.keys(files)
        .filter((name) => new RegExp(`word/${kind}\\d*\\.xml$`).test(name))
        .map((name) => part(name));
    const headers = partsNamed("header").map((xml) => xml.map(text).join(""));
    expect(headers.filter(Boolean)).toEqual(["Metadata title\tWorksheet"]);
    expect(headers).toHaveLength(2);
    const footers = partsNamed("footer");
    expect(footers).toHaveLength(2);
    for (const footer of footers) {
      expect(find(footer, "w:drawing")).toHaveLength(1);
      expect(find(footer, "w:instrText").map(text).join("")).toContain("PAGE");
      expect(footer.map(text).join("")).toContain("Open Government Licence v3.0");
    }
  });

  it("leaves generic documents without the header, title block or images", async () => {
    const { paragraphs, body: xml, files } = await exported(documentWith([body]));
    expect(paragraphs.map(text)).toEqual(["Show your working."]);
    expect(find(xml, "w:drawing")).toEqual([]);
    expect(find(xml, "w:titlePg")).toEqual([]);
    expect(Object.keys(files).filter((name) => /header|footer/.test(name))).toEqual([]);
  });

  it("starts worksheets closer to the top of the page than generic documents", async () => {
    const top = (xml: XmlNode[]) =>
      Number(attributes(one(find(xml, "w:pgMar"), "w:pgMar"))["w:top"]);
    const worksheet = await exported(worksheetWith([body], "Title"));
    const generic = await exported(documentWith([body]));
    expect(top(worksheet.body)).toBeLessThan(top(generic.body));
  });

  it("removes characters that are invalid in XML from the title paragraph and header", async () => {
    const { blocks, part, files } = await exported(
      worksheetWith([body], "Bad\u0001 title"),
    );
    expect(text(blocks[1]!)).toBe("Bad title");
    const running = Object.keys(files)
      .filter((name) => /word\/header\d*\.xml$/.test(name))
      .map((name) => part(name).map(text).join(""))
      .filter(Boolean);
    expect(running).toEqual(["Bad title\tWorksheet"]);
  });
});
