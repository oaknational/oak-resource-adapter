"use client";

import { useEffect, useRef, useState } from "react";

import type { LessonDetailsResponse } from "@oaknational/resource-adapter-dev-api-contracts";

import { fetchLessonDetails, loadedLessonDetails } from "./lesson-details-api";
import shared from "../shared/shared.module.css";
import styles from "./LessonDetails.module.css";

type DetailsState =
  | Readonly<{ state: "loading" }>
  | Readonly<{ state: "error"; message: string }>
  | Readonly<{ state: "ready"; details: LessonDetailsResponse }>;

function DetailsBody({ details }: Readonly<{ details: LessonDetailsResponse }>) {
  const { keyLearningPoints, keywords, misconceptions, outcome } = details;
  if (
    outcome === null &&
    keyLearningPoints.length === 0 &&
    keywords.length === 0 &&
    misconceptions.length === 0
  ) {
    return <p>Oak publishes no details for this lesson.</p>;
  }

  return (
    <>
      {outcome !== null && (
        <>
          <h3>Learning outcome</h3>
          <p>{outcome}</p>
        </>
      )}
      {keyLearningPoints.length > 0 && (
        <>
          <h3>Key learning points</h3>
          <ol>
            {keyLearningPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ol>
        </>
      )}
      {keywords.length > 0 && (
        <>
          <h3>Keywords</h3>
          <dl className={styles.keywords}>
            {keywords.map(({ description, keyword }) => (
              <div key={keyword}>
                <dt>{keyword}</dt>
                <dd>
                  <span aria-hidden="true"> – </span>
                  {description}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {misconceptions.length > 0 && (
        <>
          <h3>
            {misconceptions.length === 1
              ? "Common misconception"
              : "Common misconceptions"}
          </h3>
          {misconceptions.map(({ misconception, response }) => (
            <div className={styles.misconception} key={misconception}>
              <p className={styles.misconceptionText}>{misconception}</p>
              <p>{response}</p>
            </div>
          ))}
        </>
      )}
    </>
  );
}

/** Reads its lesson once per mount: key it by lesson so a new lesson starts afresh. */
export function LessonDetails({
  lessonSlug,
  programmeSlug,
}: Readonly<{ lessonSlug: string; programmeSlug: string }>) {
  const [details, setDetails] = useState<DetailsState>(() => {
    const cached = loadedLessonDetails({ lessonSlug, programmeSlug });
    return cached === undefined
      ? { state: "loading" }
      : { state: "ready", details: cached };
  });
  const loading = details.state === "loading";
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!loading) {
      return;
    }
    const controller = new AbortController();
    fetchLessonDetails({ lessonSlug, programmeSlug }, controller.signal).then(
      (loaded) => setDetails({ state: "ready", details: loaded }),
      (cause: unknown) => {
        if (!controller.signal.aborted) {
          setDetails({
            state: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "The lesson details could not load.",
          });
        }
      },
    );
    return () => controller.abort();
  }, [loading, lessonSlug, programmeSlug]);

  return (
    <section aria-labelledby="lesson-details-heading" className={styles.lessonDetails}>
      <h2
        className={shared.sectionHeading}
        id="lesson-details-heading"
        ref={heading}
        tabIndex={-1}
      >
        Lesson details
      </h2>
      <div aria-live="polite">
        {details.state === "loading" && <p>Loading the lesson details…</p>}
        {details.state === "error" && (
          <p className={shared.errorMessage}>{details.message}</p>
        )}
      </div>
      {details.state === "error" && (
        <button
          className={shared.workerTestButton}
          onClick={() => {
            setDetails({ state: "loading" });
            heading.current?.focus();
          }}
          type="button"
        >
          Try again
        </button>
      )}
      {details.state === "ready" && <DetailsBody details={details.details} />}
    </section>
  );
}
