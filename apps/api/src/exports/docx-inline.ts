import type { InlineContent } from "@oaknational/resource-document";
import {
  AlignmentType,
  Paragraph,
  Tab,
  TextRun,
  type IParagraphOptions,
  type IRunOptions,
} from "docx";

import { readableMathText } from "./math-text";

export function xmlText(value: string): string {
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

export function textRuns(text: string, options: IRunOptions = {}): TextRun[] {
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

export function inlineParagraphs(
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
        ...textRuns(run.text, run.strong ? { ...runOptions, bold: true } : runOptions),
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

export function label(text: string, options: IParagraphOptions = {}): Paragraph {
  return new Paragraph({ style: "Normal", ...options, children: textRuns(text) });
}

export function captionParagraphs(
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
