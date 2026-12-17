import { AlignmentType, BorderStyle, type IStylesOptions } from "docx";

import { bodyFont, heading, rule } from "./docx-layout";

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
const headingSizes: Readonly<Record<number, number>> = { 1: 36, 2: 32 };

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

export function documentStyles(language: string, ruledTitle: boolean): IStylesOptions {
  return {
    default: {
      document: {
        run: { ...normalRun, language: { value: language } },
        paragraph: normalParagraph,
      },
      heading1: headingStyle(1, ruledTitle),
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
  };
}
