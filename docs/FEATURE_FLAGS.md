# Feature flags

## Accessing feature flags

Feature flags are retrieved via the **internal API** (`/trpc/internal/featureFlags.get`), which is private to the Resource Adapter UI component. External hosts like OWA never call this endpoint directly.

See [API boundaries](API_BOUNDARIES.md) for details on public vs. internal routers.

## Implementation

In production, flags are evaluated by PostHog.

In development and tests, we use `createInMemoryFeatureFlags`.

`service.ts` chooses which implementation to use based on `NODE_ENV` and
`USE_POSTHOG`.

## Flags control rollout, not authorisation

Flags are for rollout decisions, not access control.

Access control belongs in `authentication.ts` and in the
`authenticatedProcedure` used by the API routes.

Two practical rules:

- A flag is evaluated against the teacher's ID. A signed-out caller is
  evaluated as `signed-out`, with the person property `signed_in` false.
- If PostHog fails, evaluation returns `false` and we log the error. That keeps
  behaviour on the safe/default path, which for
  `capabilities-worksheet-scaffolding` means no teacher is offered it.

## Naming

Use lower-case, hyphenated names: `<area>-<behaviour>`.

Write the name so it reads like a true statement when the flag is on:

```text
capabilities-worksheet-scaffolding    offers a capability to a teacher
generation-word-export            adds an artifact format alongside PDF
model-invocation-paused           stops invocation entirely
```

`false` should represent current production behaviour. Name flags for the new or
exceptional path, not the existing one.

| Avoid                      | Why                                        |
| -------------------------- | ------------------------------------------ |
| `worksheet-v2`             | Names a version rather than a behaviour.   |
| `enable-legacy-worksheets` | Off would mean the legacy path is on.      |
| `experiment-3`             | Carries no information about what changes. |

## The catalogue owns the list

`apps/api/src/feature-flags/catalogue.ts` is the register of record. Its keys
generate `FeatureFlagKey`, so reading an unregistered flag is a compile error
rather than a silent `false`:

```ts
export const featureFlagCatalogue = {
  "feature-flags-smoke-test-enabled": {
    purpose: "Verifies feature-flag evaluation wiring across environments.",
    owner: "@person",
    default: false,
  },
} as const satisfies Readonly<Record<string, FeatureFlagCatalogueEntry>>;
```

- `purpose`: what the flag is guarding.
- `owner`: one GitHub handle (not a team alias), responsible for rollout and
  cleanup.
- `default`: fallback when PostHog is not used. Keep this `false`; flags that
  must be on in development go in `developmentFlags` in
  `apps/api/src/feature-flags/service.ts`.

## Adding a flag

1. Register the key in `apps/api/src/feature-flags/catalogue.ts` with its
   `purpose`, `owner`, and a `false` default.
2. Create the flag in PostHog under the same key before the code reading it
   ships. A key absent from PostHog evaluates `false`. Create it in every
   PostHog project ORA reads.

## Pausing ORA

Turn `model-invocation-paused` on for 100% of users in the production PostHog
project. Within 30 seconds:

- no teacher is offered a capability, and signed-out `available` is false;
- the dialog says Adapt with AI is unavailable right now, and starts no model
  job; one already open keeps its worksheet and downloads;
- jobs already running finish;
- labs teaching materials are still listed.

Turn it off to resume.

## Rolling out a capability

`capabilities-worksheet-scaffolding` offers worksheet scaffolding. Outside
production it stays at 100%, or scaffolding disappears there.

To stage a launch, give the flag one release condition: `signed_in` equals
`true`, rolled out to a percentage. PostHog hashes the teacher's ID, so each
teacher gets the same answer every time, and raising the percentage only adds
teachers. Signed-out callers stay out until the full launch, otherwise a
teacher could create an account from ORA's prompt and then not be offered ORA.

To launch fully, replace the condition with 100% of all users.

## Retiring a flag

1. Delete the branch and the function it guarded, leaving the kept behaviour
   unconditional, then remove the catalogue entry. The compiler finds every
   remaining reader.
2. Ship that change.
3. Delete the flag in PostHog.

Do not delete the PostHog flag first. If you do, evaluation falls back to
`false` while the code still branches, which silently rolls teachers back to
the old path until code removal is deployed.

## Local development

The in-memory implementation is used unless `NODE_ENV=production` or
`USE_POSTHOG=true`, so developing either side of a flag needs no PostHog
credentials. It turns on `developmentFlags` and leaves the rest at their
catalogue default. `POSTHOG_API_KEY` and `POSTHOG_HOST` (defaulting to the EU host)
configure the adapter when it is used.

With `POSTHOG_SECRET_KEY` set, the adapter evaluates flags in process and
reloads their definitions when a request finds them 30 seconds old. While a
reload fails, it asks PostHog on every check instead. Without the key,
every evaluation is a request to PostHog and a change applies from the next
request.

`FEATURE_FLAG_TRANSPORT=in-memory` keeps the in-memory implementation even when
`NODE_ENV=production`, which is what serving a `next build` does. The browser
tests set it so they can skip `next dev` compilation. A deployment with
`VERCEL_ENV=production` refuses it.

## Contract boundary

Flag names are service-owned and intentionally not part of the published
package API.

The contracts package only exposes the internal wire shape for enabled flag
names (`readonly string[]`).

See [API boundaries](API_BOUNDARIES.md).
