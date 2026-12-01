import { parseColor } from "@oaknational/oak-components";
import { styled } from "styled-components";

export const AppliedTransformation = styled.div`
  background: ${parseColor("bg-primary")};
  border: 1px solid ${parseColor("border-neutral-lighter")};
  border-left: 0.25rem solid ${parseColor("border-decorative2")};
  border-radius: 0.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-top: 0.75rem;
  padding: 1.5rem 1rem 1rem;
  position: relative;
`;

export const AppliedTransformationLabel = styled.span`
  background: ${parseColor("bg-decorative2-very-subdued")};
  border: 1px solid ${parseColor("border-decorative2")};
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
  left: 0.75rem;
  line-height: 1;
  padding: 0.25rem 0.5rem;
  position: absolute;
  top: 0;
  transform: translateY(-50%);
`;

export const ResponseSpace = styled.div<{
  $kind: "box" | "grid" | "lines";
  $lines: number;
}>`
  background-image: ${({ $kind, theme }) => {
    const line = parseColor("border-neutral")({ theme });

    if ($kind === "grid") {
      return `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px)`;
    }

    if ($kind === "lines") {
      return `repeating-linear-gradient(to bottom, transparent 0, transparent 1.75rem, ${line} 1.75rem, ${line} calc(1.75rem + 1px))`;
    }

    return "none";
  }};
  background-size: ${({ $kind }) => ($kind === "grid" ? "1.5rem 1.5rem" : "auto")};
  border: ${({ $kind, theme }) =>
    $kind === "box" ? `1px solid ${parseColor("border-neutral")({ theme })}` : "0"};
  min-height: ${({ $lines }) => Math.max(4, $lines * 1.75)}rem;
  width: 100%;
`;

export const DefinitionList = styled.dl`
  display: grid;
  gap: 0.75rem;
  margin: 0;

  dt {
    font-weight: 700;
  }

  dd {
    margin: 0.25rem 0 0;
  }
`;

export const Figure = styled.figure`
  margin: 0;

  img {
    height: auto;
    max-width: 100%;
  }

  figcaption {
    margin-top: 0.5rem;
  }
`;

export const Table = styled.table`
  border-collapse: collapse;
  width: 100%;

  th,
  td {
    border: 1px solid ${parseColor("border-neutral")};
    min-width: 2rem;
    padding: 0.5rem;
  }

  th {
    text-align: left;
  }

  th:focus-visible,
  td:focus-visible {
    outline: 3px solid ${parseColor("border-primary")};
    outline-offset: -3px;
  }
`;

export const ScrollableRegion = styled.div`
  max-width: 100%;
  overflow-x: auto;

  &:focus-visible {
    outline: 3px solid ${parseColor("border-primary")};
    outline-offset: 2px;
  }
`;

export const CodeBlock = styled(ScrollableRegion).attrs({ as: "pre" })`
  margin: 0;
`;
