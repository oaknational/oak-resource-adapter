import {
  AlignmentType,
  BorderStyle,
  ExternalHyperlink,
  Footer,
  Header,
  HeightRule,
  ImageRun,
  LineRuleType,
  type IParagraphOptions,
  PageNumber,
  Paragraph,
  Tab,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  TextRun,
  VerticalAlignTable,
  WidthType,
} from "docx";

import { oakAcorn, titleUnderline, worksheetIcon } from "./worksheet-images";

const licenceUrl =
  "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/";
const termsUrl = "https://www.thenational.academy/legal/terms-and-conditions";
const lexend = "Lexend";
// Oak's text-subdued token (Grey 60).
const textSubdued = "575757";

const iconPixels = 48;
// Inline images sit on the baseline, so the acorn matches the page number's digit height.
const acornPixels = { width: 10, height: 13 };
// Header height decides where later pages start; spacing after the last header paragraph is not honoured by every viewer.
const runningHeaderGap = 560;
// Header and page one share one header distance; this lowers the running header's text to where the original has it.
const runningHeaderLead = 250;
export const worksheetHeaderDistance = 250;
const underlineHeightPixels = 6;
const twipsPerPixel = 15;

const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } as const;
const noBorders = { top: none, bottom: none, left: none, right: none };
const noMargins = { top: 0, bottom: 0, left: 0, right: 0 };

function cell(width: number, children: Paragraph[], left = 0): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    verticalAlign: VerticalAlignTable.CENTER,
    borders: noBorders,
    margins: { ...noMargins, left },
    children,
  });
}

function cellParagraph(
  children: (TextRun | ImageRun | ExternalHyperlink)[],
  options: IParagraphOptions = {},
): Paragraph {
  return new Paragraph({
    style: "Normal",
    alignment: AlignmentType.LEFT,
    spacing: { before: 0, after: 0 },
    children,
    ...options,
  });
}

export function worksheetHeader(contentWidth: number): Table {
  const text = { size: 24, font: lexend, bold: true } as const;
  const widths = { name: 1300, line: 3000, icon: 720, label: 1500, labelGap: 80 };
  const gap =
    contentWidth -
    widths.name -
    widths.line -
    widths.icon -
    widths.label -
    widths.labelGap;
  const columnWidths = [
    widths.name,
    widths.line,
    gap,
    widths.icon + widths.labelGap,
    widths.label,
  ];
  return new Table({
    width: { size: contentWidth, type: WidthType.DXA },
    columnWidths,
    layout: TableLayoutType.FIXED,
    borders: { ...noBorders, insideHorizontal: none, insideVertical: none },
    rows: [
      new TableRow({
        height: { value: iconPixels * twipsPerPixel, rule: HeightRule.ATLEAST },
        children: [
          cell(widths.name, [cellParagraph([new TextRun({ text: "Name:", ...text })])]),
          cell(widths.line, [
            cellParagraph([], {
              border: {
                bottom: {
                  style: BorderStyle.SINGLE,
                  size: 6,
                  color: "000000",
                  space: 0,
                },
              },
              run: text,
            }),
          ]),
          cell(gap, [cellParagraph([])]),
          cell(widths.icon + widths.labelGap, [
            cellParagraph([
              new ImageRun({
                data: worksheetIcon,
                type: "png",
                transformation: { width: iconPixels, height: iconPixels },
                altText: { name: "Worksheet icon", title: "", description: "" },
              }),
            ]),
          ]),
          cell(widths.label, [
            cellParagraph([new TextRun({ text: "Worksheet", ...text })]),
          ]),
        ],
      }),
    ],
  });
}

export function worksheetTitleParagraph(title: string): Paragraph {
  return new Paragraph({
    style: "Heading1",
    keepNext: true,
    children: [new TextRun({ text: title })],
  });
}

export function titleUnderlineParagraph(contentWidth: number): Paragraph {
  return new Paragraph({
    style: "Normal",
    spacing: {
      before: 0,
      after: 240,
      line: underlineHeightPixels * twipsPerPixel,
      lineRule: LineRuleType.EXACT,
    },
    children: [
      new ImageRun({
        data: titleUnderline,
        type: "png",
        transformation: {
          width: Math.round(contentWidth / twipsPerPixel),
          height: underlineHeightPixels,
        },
        altText: { name: "Title underline", title: "", description: "" },
      }),
    ],
  });
}

export function worksheetRunningHeader(title: string, contentWidth: number): Header {
  const small = { size: 18, font: lexend } as const;
  return new Header({
    children: [
      new Paragraph({
        style: "Normal",
        spacing: {
          before: 0,
          after: 0,
          line: runningHeaderLead,
          lineRule: LineRuleType.EXACT,
        },
      }),
      new Paragraph({
        style: "Normal",
        alignment: AlignmentType.LEFT,
        spacing: { before: 0, after: 0 },
        tabStops: [{ type: TabStopType.RIGHT, position: contentWidth }],
        children: [
          new TextRun({ text: title, ...small }),
          new TextRun({ children: [new Tab()], ...small }),
          new TextRun({ text: "Worksheet", ...small, bold: true }),
        ],
      }),
      new Paragraph({
        style: "Normal",
        spacing: {
          before: 0,
          after: 0,
          line: runningHeaderGap,
          lineRule: LineRuleType.EXACT,
        },
      }),
    ],
  });
}

export function worksheetFirstPageHeader(): Header {
  return new Header({
    children: [
      new Paragraph({
        style: "Normal",
        spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT },
      }),
    ],
  });
}

export function worksheetFooter(contentWidth: number): Footer {
  const small = { size: 18, font: lexend, color: textSubdued } as const;
  const line = (
    children: (TextRun | ExternalHyperlink | ImageRun)[],
    tabStops: IParagraphOptions["tabStops"] = [],
  ) =>
    new Paragraph({
      style: "Normal",
      alignment: AlignmentType.LEFT,
      spacing: { before: 0, after: 0 },
      tabStops,
      children,
    });
  return new Footer({
    children: [
      line(
        [
          new TextRun({
            text: `© Oak National Academy ${new Date().getFullYear()}`,
            ...small,
            bold: true,
          }),
          new TextRun({ text: ".", ...small }),
          new TextRun({ children: [new Tab()], ...small }),
          new TextRun({
            children: [PageNumber.CURRENT],
            size: 24,
            font: lexend,
            bold: true,
          }),
          new TextRun({ text: "\u2003", size: 24 }),
          new ImageRun({
            data: oakAcorn,
            type: "png",
            transformation: acornPixels,
            altText: { name: "Oak logo", title: "", description: "" },
          }),
        ],
        [{ type: TabStopType.RIGHT, position: contentWidth }],
      ),
      line([
        new TextRun({ text: "Licensed on the ", ...small }),
        new ExternalHyperlink({
          link: licenceUrl,
          children: [
            new TextRun({
              text: "Open Government Licence v3.0",
              ...small,
              underline: {},
            }),
          ],
        }),
        new TextRun({ text: ", except where otherwise stated. See ", ...small }),
        new ExternalHyperlink({
          link: termsUrl,
          children: [
            new TextRun({ text: "Oak terms & conditions", ...small, underline: {} }),
          ],
        }),
        new TextRun({ text: ".", ...small }),
      ]),
    ],
  });
}
