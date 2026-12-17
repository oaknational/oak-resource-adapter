import type { ResourceAdapterAuthenticatedTeacher } from "@oaknational/resource-adapter-contracts/server";

import type { FeatureFlagKey } from "./catalogue";

/** `null` is a signed-out caller. */
export type FeatureFlagTarget = Pick<
  ResourceAdapterAuthenticatedTeacher,
  "teacherId"
> | null;

/** API-local interface implemented by each feature-flag provider. */
export type FeatureFlagServiceType = Readonly<{
  isEnabled: (
    flag: FeatureFlagKey,
    target: FeatureFlagTarget,
  ) => Promise<boolean> | boolean;
  getEnabledFlags: (
    target: FeatureFlagTarget,
  ) => Promise<readonly FeatureFlagKey[]> | readonly FeatureFlagKey[];
}>;
