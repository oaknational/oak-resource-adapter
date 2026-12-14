import {
  lessonDetailsResponseSchema,
  type LessonDetailsResponse,
  type OakMaterialRequest,
} from "@oaknational/resource-adapter-dev-api-contracts";

import { adapterProxyPath, readApiResponse } from "../../harness-api";

type LessonIdentity = OakMaterialRequest["lesson"];

const loaded = new Map<string, LessonDetailsResponse>();

function keyOf({ lessonSlug, programmeSlug }: LessonIdentity): string {
  return `${programmeSlug}/${lessonSlug}`;
}

export function loadedLessonDetails(
  lesson: LessonIdentity,
): LessonDetailsResponse | undefined {
  return loaded.get(keyOf(lesson));
}

export async function fetchLessonDetails(
  lesson: LessonIdentity,
  signal: AbortSignal,
): Promise<LessonDetailsResponse> {
  const request: OakMaterialRequest = { lesson };
  const response = await fetch(`${adapterProxyPath}/dev/lesson-details`, {
    body: JSON.stringify(request),
    headers: { "Content-Type": "application/json" },
    method: "POST",
    signal,
  });

  const details = await readApiResponse(
    response,
    lessonDetailsResponseSchema,
    "Lesson details",
  );
  loaded.set(keyOf(lesson), details);
  return details;
}
