"use client";

import { OakMaterialTable } from "./OakMaterialTable";
import { TransformationControls } from "./TransformationControls";
import { TransformationDocumentComparison } from "./TransformationDocumentComparison";
import { TransformationResults } from "./TransformationResults";
import { useTransformationWorkbench } from "./useTransformationWorkbench";
import { ScenarioLayout } from "../shared/ScenarioLayout";
import { lessonNavigationItems } from "../shared/ScenarioNavigation";
import shared from "../shared/shared.module.css";
import styles from "./TransformationsView.module.css";
import type {
  LessonScenario,
  LessonScenarioNavigationItem,
} from "../../scenario-types";

export function TransformationsView({
  initialKind,
  scenario,
  scenarioNavigation,
}: Readonly<{
  initialKind?: string | undefined;
  scenario: LessonScenario;
  scenarioNavigation: readonly LessonScenarioNavigationItem[];
}>) {
  const workbench = useTransformationWorkbench(scenario, initialKind);

  return (
    <ScenarioLayout
      hrefFor={(id) => `/?view=transformations&lesson=${id}`}
      items={lessonNavigationItems(scenarioNavigation)}
      label="Transformation fixtures"
      selectedId={scenario.id}
    >
      <article className={`${shared.page} ${styles.view}`}>
        <p className={shared.eyebrow}>Individual prompt tools</p>
        <h1>Test transformations</h1>
        <p>
          Preview prompts and run transformations directly against the selected fixture.
        </p>

        {workbench.catalogueError !== null && (
          <p className={shared.errorMessage} role="alert">
            {workbench.catalogueError}
          </p>
        )}

        <TransformationControls {...workbench} />
        <TransformationResults {...workbench} />
        <TransformationDocumentComparison {...workbench} />
        <OakMaterialTable {...workbench} />
      </article>
    </ScenarioLayout>
  );
}
