# UI local development workflow

This document describes how to test local, unpublished changes to
`@oaknational/resource-adapter` inside a host app such as OWA. For most work
the local harness (`pnpm dev`) is enough; reach for this workflow when a
change needs verifying against the real OWA integration before it is
released. How releases themselves work is covered in the
[release process](RELEASE_PROCESS.md).

## Storybook

`pnpm storybook` serves the UI package's stories at http://localhost:6006.
They live in `packages/ui/src/stories` and cover every state a teacher can
reach, rendered from fixtures, so they need no API, account or harness.

`pnpm test:storybook` renders every story in headless Chromium and fails on
any axe violation, as CI does. Install the browser once first with
`pnpm exec playwright install --only-shell chromium`.

## How yalc works

[yalc](https://github.com/wclr/yalc) is a small tool that acts like a local
npm registry. `yalc publish` packs a package exactly as npm would (it respects
the `files` field, so the host receives `dist`, `package.json`, README and
LICENSE) and stores it under `~/.yalc`. `yalc add` in a consuming app copies
that package into a `.yalc/` folder and points the app's `package.json` at it
with a `file:` path, so the next `pnpm install` treats it like any installed
dependency. OWA's `.gitignore`, ESLint and Jest configs already ignore
`.yalc/`, and `yalc.lock` is gitignored, so linking leaves no accidental
commits.

## Prerequisites

- yalc installed globally: `pnpm i -g yalc`
- This repository and OWA checked out on the same machine. They do not need
  to be sibling directories or share a parent: yalc's store lives in the
  user's home directory (`~/.yalc`), so any two checkout locations work.

## Testing UI-only changes

Use this flow when the contracts and resource-document packages are unchanged
(their published versions are fine) and only the UI package has local changes.

1. In `packages/ui`, run `pnpm publish:local`. This builds the package and
   publishes it to yalc's local store.
2. In OWA, run `pnpm use-local-resource-adapter`. This removes the installed
   package and links the local copy. (Before the package is an OWA
   dependency, run `yalc add @oaknational/resource-adapter && pnpm install`
   instead, because `pnpm remove` fails on a package that is not installed.)
3. Start OWA as usual. The linked build is used wherever OWA imports
   `@oaknational/resource-adapter`.

The UI package's dependencies on contracts and resource-document resolve from
the public registry as normal, so no further setup is needed.

## Testing published package changes together

Use this flow when local changes span the published packages, or before their
first publish.

The extra step exists because yalc cannot resolve pnpm workspace versions:
the packages' `workspace:*` dependencies become `*` in the linked copies, which
pnpm tries (and before first publish, fails) to resolve from the registry.
Overrides redirect them to the linked copies.

1. Run `pnpm publish:local` in `packages/resource-document`, then
   `packages/contracts`, then `packages/ui`.
2. In OWA, run
   `yalc add @oaknational/resource-document @oaknational/resource-adapter-contracts @oaknational/resource-adapter`.
3. Add an override to OWA's `pnpm-workspace.yaml`. It must go there, not in
   `package.json`: pnpm 11 ignores a `pnpm.overrides` field in
   `package.json`.

   ```yaml
   overrides:
     "@oaknational/resource-document": "file:./.yalc/@oaknational/resource-document"
     "@oaknational/resource-adapter-contracts": "file:./.yalc/@oaknational/resource-adapter-contracts"
   ```

4. Run `pnpm install`. All three packages now resolve to the linked copies,
   including the UI package's own contracts and document dependencies.

## Iterating on changes

After further edits, rebuild and push from the changed package:

```sh
pnpm build && yalc push
```

`yalc push` republishes to the local store and updates every app that has the
package linked in one step, so there is no need to re-run `yalc add`.

## Cleaning up

In OWA:

1. Remove the override from `pnpm-workspace.yaml` if it was added.
2. Run `yalc remove @oaknational/resource-adapter` (and
   `@oaknational/resource-adapter-contracts` and
   `@oaknational/resource-document` if linked), or the convenience script
   `pnpm remove-local-resource-adapter`.
3. Run `pnpm install` to reinstall the published packages.

`git status` in OWA should then show no changes from the linking session.

## Gotchas

- The host app must list `@oaknational/resource-adapter` in `transpilePackages`
  in its Next.js config (the harness already does). Without it, Next
  externalises the package on the server, and its oak-components import runs
  in plain Node ESM, which fails with `Cannot find module ... next/image` and
  a 500 on any page using the components.

- The override and the `.yalc/` folder are local-only test state. Never
  commit them.
- If OWA behaves as though changes are missing, re-run `pnpm build` and
  `yalc push` in the changed package; yalc serves whatever was last
  published, not the current source.
