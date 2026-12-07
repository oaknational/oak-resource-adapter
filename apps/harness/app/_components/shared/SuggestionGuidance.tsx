import type { TransformationCatalogueItem } from "@oaknational/resource-adapter-dev-api-contracts";

import styles from "./SuggestionGuidance.module.css";

export function SuggestionGuidance({
  guidance,
}: Readonly<{ guidance: TransformationCatalogueItem["suggestion"] }>) {
  if ("offer" in guidance) {
    return (
      <div className={styles.guidanceGrid}>
        <div className={styles.useGuidance}>
          <h4>Always offered</h4>
          <p>{guidance.reason}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.guidanceGrid}>
      <div className={styles.useGuidance}>
        <h4>Use when</h4>
        <p>{guidance.useWhen}</p>
      </div>
      <div className={styles.avoidGuidance}>
        <h4>Avoid when</h4>
        <p>{guidance.avoidWhen}</p>
      </div>
    </div>
  );
}
