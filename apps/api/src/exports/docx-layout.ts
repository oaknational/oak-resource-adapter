import { BorderStyle, type ISectionOptions, type Paragraph, type Table } from "docx";

export type Block = Paragraph | Table;
export type SectionOptions = Omit<ISectionOptions, "children"> & { children: Block[] };

export interface ProfileOutput {
  section: SectionOptions;
  /** Whether Heading 1 draws its own bottom rule. */
  ruledTitle: boolean;
}

export const bodyFont = "Lexend";
const pageWidth = 11906;
const pageHeight = 16838;
const margin = 1134;
export const contentWidth = pageWidth - margin * 2;
export const contentHeight = pageHeight - margin * 2;
export const writingLineHeight = 400;
export const gridCellSize = 400;
export const responseSpaceGeometry = { width: contentWidth, cellSize: gridCellSize };
export const twipsPerPixel = 15;
export const maxImagePixelHeight = 600;
const maxHeadingLevel = 9;
export const questionIndent = 425;
export const rule = { style: BorderStyle.SINGLE, size: 4, color: "777777" } as const;
export const noRule = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } as const;

export function heading(level: number): string {
  return `Heading${Math.min(Math.max(level, 1), maxHeadingLevel)}`;
}

/**
 * A model heading inside a question must sit below the heading the question
 * falls under, or Word's outline puts question content outside its task.
 * Raising rather than offsetting the level avoids outline gaps.
 */
export function headingLevel(headingFloor: number, level: number): number {
  return Math.min(Math.max(headingFloor + 1, level), maxHeadingLevel);
}

export function pageProperties(
  margins: { top?: number; header?: number; footer?: number } = {},
) {
  return {
    size: { width: pageWidth, height: pageHeight },
    margin: { top: margin, bottom: margin, left: margin, right: margin, ...margins },
  };
}
