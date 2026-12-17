import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repositoryRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const temporaryDirectory = await mkdtemp(join(tmpdir(), "resource-adapter-package-"));
const zodFreeTemporaryDirectory = await mkdtemp(
  join(tmpdir(), "resource-document-zod-free-"),
);
const owaTemporaryDirectory = await mkdtemp(join(tmpdir(), "resource-adapter-owa-"));

// The consumers below sit outside the workspace, so pnpm would otherwise run
// them with whatever version is on PATH rather than the one CI uses.
const { packageManager } = JSON.parse(
  await readFile(join(repositoryRoot, "package.json"), "utf8"),
);

function run(command, arguments_, cwd) {
  execFileSync(command, arguments_, {
    cwd,
    stdio: "inherit",
  });
}

async function findTarball(matches) {
  const files = await readdir(temporaryDirectory);
  const tarball = files.find(matches);

  if (!tarball) {
    throw new Error("Could not find package artifact.");
  }

  return join(temporaryDirectory, tarball);
}

// Pin peers to the workspace-resolved versions so the check cannot break
// when a peer publishes a new version outside our lockfile.
async function installedVersion(packageName, workspacePackage = "ui") {
  const manifest = await readFile(
    join(
      repositoryRoot,
      `packages/${workspacePackage}/node_modules`,
      packageName,
      "package.json",
    ),
    "utf8",
  );
  return JSON.parse(manifest).version;
}

// The versions OWA's main branch resolves, read from the root importer of its
// lockfile.
async function owaResolvedVersions(packageNames) {
  const response = await fetch(
    "https://raw.githubusercontent.com/oaknational/Oak-Web-Application/main/pnpm-lock.yaml",
  );
  if (!response.ok) {
    throw new Error(`Could not read OWA's lockfile: HTTP ${response.status}.`);
  }
  const lines = (await response.text()).split("\n");
  const versions = {};
  let packageName;

  for (const line of lines.slice(lines.indexOf("  .:") + 1)) {
    if (/^ {0,2}\S/.test(line)) {
      break;
    }
    const dependency = /^ {6}'?(.+?)'?:$/.exec(line)?.[1];
    if (dependency) {
      packageName = dependency;
      continue;
    }
    const version = /^ {8}version: ([^(\s]+)/.exec(line)?.[1];
    if (version && packageNames.includes(packageName)) {
      versions[packageName] = version;
    }
  }

  const missing = packageNames.filter((name) => !(name in versions));
  if (missing.length > 0) {
    throw new Error(`OWA's lockfile resolves no ${missing.join(", ")}.`);
  }
  // Each value becomes an install spec, so a URL or file: path would install
  // from wherever it points.
  for (const [name, version] of Object.entries(versions)) {
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
      throw new Error(
        `OWA's lockfile resolves ${name} to ${version}, not a registry version.`,
      );
    }
  }
  return versions;
}

function readPackedManifest(tarball) {
  return JSON.parse(readPackedFile(tarball, "package/package.json"));
}

function readPackedFile(tarball, file) {
  return execFileSync("tar", ["-xOf", tarball, file], {
    encoding: "utf8",
  });
}

function listPackedFiles(tarball) {
  return execFileSync("tar", ["-tf", tarball], { encoding: "utf8" })
    .split("\n")
    .filter((file) => file.length > 0);
}

try {
  await Promise.all([
    rm(join(repositoryRoot, "packages/contracts/dist"), {
      force: true,
      recursive: true,
    }),
    rm(join(repositoryRoot, "packages/ui/dist"), {
      force: true,
      recursive: true,
    }),
    rm(join(repositoryRoot, "packages/resource-document/dist"), {
      force: true,
      recursive: true,
    }),
  ]);
  run("pnpm", ["build"], repositoryRoot);

  run(
    "pnpm",
    [
      "--filter",
      "@oaknational/resource-adapter-contracts",
      "pack",
      "--pack-destination",
      temporaryDirectory,
    ],
    repositoryRoot,
  );

  run(
    "pnpm",
    [
      "--filter",
      "@oaknational/resource-document",
      "pack",
      "--pack-destination",
      temporaryDirectory,
    ],
    repositoryRoot,
  );

  run(
    "pnpm",
    [
      "--filter",
      "@oaknational/resource-adapter",
      "pack",
      "--pack-destination",
      temporaryDirectory,
    ],
    repositoryRoot,
  );

  const uiTarball = await findTarball(
    (file) => /^oaknational-resource-adapter-\d/.test(file) && file.endsWith(".tgz"),
  );
  const contractsTarball = await findTarball(
    (file) =>
      /^oaknational-resource-adapter-contracts-\d/.test(file) && file.endsWith(".tgz"),
  );
  const resourceDocumentTarball = await findTarball(
    (file) => /^oaknational-resource-document-\d/.test(file) && file.endsWith(".tgz"),
  );
  const contractsManifest = readPackedManifest(contractsTarball);
  const resourceDocumentManifest = readPackedManifest(resourceDocumentTarball);
  const uiManifest = readPackedManifest(uiTarball);

  if (
    contractsManifest.version !== uiManifest.version ||
    resourceDocumentManifest.version !== uiManifest.version
  ) {
    throw new Error(
      "Published UI, contracts and resource-document packages must use the same version.",
    );
  }

  if (
    uiManifest.dependencies?.["@oaknational/resource-adapter-contracts"] !==
    contractsManifest.version
  ) {
    throw new Error(
      "Published UI package must depend on the matching exact contracts version.",
    );
  }

  for (const [consumerName, manifest] of [
    ["UI", uiManifest],
    ["contracts", contractsManifest],
  ]) {
    if (
      manifest.dependencies?.["@oaknational/resource-document"] !==
      resourceDocumentManifest.version
    ) {
      throw new Error(
        `Published ${consumerName} package must depend on the matching exact resource-document version.`,
      );
    }
  }

  async function installConsumer(directory, name, peerVersions) {
    await writeFile(
      join(directory, "package.json"),
      JSON.stringify(
        {
          name,
          private: true,
          type: "module",
          packageManager,
          dependencies: {
            ...peerVersions,
            "@oaknational/resource-adapter-contracts": `file:${contractsTarball}`,
            "@oaknational/resource-adapter": `file:${uiTarball}`,
            "@oaknational/resource-document": `file:${resourceDocumentTarball}`,
          },
        },
        null,
        2,
      ),
    );

    // The tarballs depend on workspace packages that are not published, so these
    // overrides have to apply. pnpm 11 ignores the manifest's `pnpm` field. The
    // root workspace's release-age exclusion does not reach this directory.
    //
    // pnpm installs past an unmet peer range and exits 0 unless peers are
    // strict. Every peer the packages declare is installed above, so the missing
    // ones ignored here are third-party peers only a full host supplies.
    await writeFile(
      join(directory, "pnpm-workspace.yaml"),
      `overrides:
  "@oaknational/resource-adapter-contracts": "file:${contractsTarball}"
  "@oaknational/resource-document": "file:${resourceDocumentTarball}"
minimumReleaseAgeExclude:
  - "@oaknational/*"
strictPeerDependencies: true
peerDependencyRules:
  ignoreMissing:
    - "*"
`,
    );

    run("pnpm", ["install", "--config.auto-install-peers=false"], directory);
  }

  await installConsumer(temporaryDirectory, "resource-adapter-artifact-consumer", {
    "@oaknational/oak-components": await installedVersion(
      "@oaknational/oak-components",
    ),
    "@portabletext/react": await installedVersion("@portabletext/react"),
    next: await installedVersion("next"),
    "next-cloudinary": await installedVersion("next-cloudinary"),
    react: await installedVersion("react"),
    "react-dom": await installedVersion("react-dom"),
    "styled-components": await installedVersion("styled-components"),
    zod: await installedVersion("zod", "contracts"),
  });

  // OWA is the only host, so its versions are the ones the published peer
  // ranges have to accept.
  await installConsumer(
    owaTemporaryDirectory,
    "resource-adapter-owa-consumer",
    await owaResolvedVersions([
      ...new Set(
        [uiManifest, contractsManifest, resourceDocumentManifest].flatMap((manifest) =>
          Object.keys(manifest.peerDependencies ?? {}),
        ),
      ),
    ]),
  );

  await writeFile(
    join(temporaryDirectory, "allowance-smoke.mjs"),
    `import assert from "node:assert/strict";
import { getTeacherAllowance } from "@oaknational/resource-adapter/internal/allowance";
assert.equal(typeof getTeacherAllowance, "function");
`,
  );
  run("node", ["allowance-smoke.mjs"], temporaryDirectory);

  // Peer, not a dependency: the parsing entries hand out or execute schemas,
  // and zod throws when a schema meets a foreign major. Optional because the
  // root runtime and type-only imports need no zod. Declaration reachability
  // and the isolated runtime smoke test below hold us to both halves.
  if (
    resourceDocumentManifest.peerDependencies?.zod !== "^4" ||
    resourceDocumentManifest.peerDependenciesMeta?.zod?.optional !== true
  ) {
    throw new Error(
      "Resource-document must expose its Zod peer dependency as optional.",
    );
  }

  for (const [entry, needsZod] of [
    ["index", false],
    ["markup/index", false],
    ["parse", false],
    ["schema/index", true],
  ]) {
    const reached = new Set();
    const pending = [`package/dist/${entry}.d.ts`];
    let reachesZod = false;

    while (pending.length > 0) {
      const file = pending.pop();
      if (reached.has(file)) {
        continue;
      }
      reached.add(file);
      const declaration = readPackedFile(resourceDocumentTarball, file);
      if (/from "zod/.test(declaration)) {
        reachesZod = true;
      }
      for (const [, specifier] of declaration.matchAll(/from "(\.[^"]*)\.js"/g)) {
        pending.push(join(dirname(file), `${specifier}.d.ts`).replaceAll("\\", "/"));
      }
    }

    if (reachesZod !== needsZod) {
      throw new Error(
        needsZod
          ? `Published resource-document ${entry} entry no longer exposes the Zod schemas.`
          : `Published resource-document ${entry} entry reaches zod, so a type-only consumer must install it.`,
      );
    }
  }

  readPackedFile(resourceDocumentTarball, "package/EXTRACTION_HANDOFF.md");
  const unexpectedFixtureFiles = listPackedFiles(resourceDocumentTarball).filter(
    (file) => file.includes("/fixtures/"),
  );
  if (unexpectedFixtureFiles.length > 0) {
    throw new Error(
      `Portable resource-document artifact contains private ORA fixtures: ${unexpectedFixtureFiles.join(", ")}`,
    );
  }

  await writeFile(
    join(temporaryDirectory, "resource-document-smoke.mjs"),
    `import assert from "node:assert/strict";
import {
  CURRENT_SCHEMA_VERSION,
  parseResourceDocument,
} from "@oaknational/resource-document/parse";
import {
  CURRENT_MARKUP_VERSION,
  parseResourceMarkup,
} from "@oaknational/resource-document/markup";

assert.equal(CURRENT_SCHEMA_VERSION, "0.1");
assert.equal(CURRENT_MARKUP_VERSION, "0.1");
const document = parseResourceMarkup(\`---
markup-version: "0.1"
schema-version: "0.1"
profile: "generic.v0"
document-id: "artifact-smoke"
language: "en-GB"
source-system: "test"
source-id: "artifact-smoke"
producer: "artifact-test"
producer-version: "1"
---

:::oak-paragraph {id="paragraph"}
Portable artifact smoke test.
:::
\`);
assert.deepEqual(parseResourceDocument(document), document);
`,
  );
  run("node", ["resource-document-smoke.mjs"], temporaryDirectory);

  await writeFile(
    join(zodFreeTemporaryDirectory, "package.json"),
    JSON.stringify(
      {
        name: "resource-document-zod-free-consumer",
        private: true,
        type: "module",
        packageManager,
        dependencies: {
          "@oaknational/resource-document": `file:${resourceDocumentTarball}`,
        },
      },
      null,
      2,
    ),
  );
  run(
    "pnpm",
    ["install", "--config.auto-install-peers=false"],
    zodFreeTemporaryDirectory,
  );
  await writeFile(
    join(zodFreeTemporaryDirectory, "root-runtime-smoke.mjs"),
    `import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
assert.throws(() => require.resolve("zod"), { code: "MODULE_NOT_FOUND" });

const {
  validateResourceDocumentInvariants,
  walkResourceDocument,
} = await import("@oaknational/resource-document");
const document = {
  schemaVersion: "0.1",
  id: "zod-free-smoke",
  profile: "generic.v0",
  language: "en-GB",
  metadata: {},
  content: [{
    id: "paragraph",
    type: "paragraph",
    content: [{ type: "text", text: "No Zod required." }],
  }],
  answers: [],
  assets: [],
  provenance: {
    source: { system: "test", id: "zod-free-smoke" },
    producer: { name: "artifact-test", version: "1" },
  },
  diagnostics: [],
};

assert.deepEqual(
  Array.from(walkResourceDocument(document), (node) => node.id),
  ["paragraph"],
);
assert.deepEqual(validateResourceDocumentInvariants(document), []);
`,
  );
  run("node", ["root-runtime-smoke.mjs"], zodFreeTemporaryDirectory);

  const rootDeclaration = readPackedFile(uiTarball, "package/dist/index.d.ts");
  for (const exportName of [
    "getResourceAdapterCapabilities",
    "ResourceAdapterDialog",
    "ResourceAdapterErrorBoundary",
    "ResourceAdapterLauncher",
    "ResourceDocumentRenderer",
  ]) {
    if (!rootDeclaration.includes(exportName)) {
      throw new Error(`Published package is missing ${exportName}.`);
    }
  }

  // "use client" must sit exactly on the component modules: app-router hosts
  // need it there, and every other module must stay callable from server code.
  //
  // Listed by hand on purpose. Deriving them from `src` would make this agree
  // with whatever the source says, so a directive added to a server-safe module
  // by mistake would pass. Adding a module means choosing a list for it.
  const clientModules = [
    "DialogLoading.js",
    "DialogNotice.js",
    "FeatureFlag.js",
    "AiMenu.js",
    "LessonAiMenu.js",
    "ResourceAdapterDialog.js",
    "ResourceAdapterErrorBoundary.js",
    "ResourceAdapterLauncher.js",
    "StickySlot.js",
    "TermsView.js",
    "AllowanceNotice.js",
    "useTermsGate.js",
    "resource-document/ResourceDocumentRenderer.js",
    "resource-document/TaskAccordion.js",
    "resource-document/WorksheetHeader.js",
    "capabilities/workflowRegistry.js",
    "capabilities/worksheet-scaffolding/WorksheetScaffoldingWorkflow.js",
    "capabilities/worksheet-scaffolding/WorksheetDownload.js",
    "useResourceDownload.js",
    "VisibleLoadingSpinner.js",
    "capabilities/worksheet-scaffolding/useWorksheetScaffolding.js",
    "capabilities/worksheet-scaffolding/useWorksheetScaffoldingPolling.js",
    "capabilities/worksheet-scaffolding/useWorksheetScaffoldingActions.js",
    "capabilities/worksheet-scaffolding/LoadingScreen.js",
    "capabilities/worksheet-scaffolding/PendingReviewControls.js",
    "capabilities/worksheet-scaffolding/PlaceholderScaffoldIllustration.js",
    "capabilities/worksheet-scaffolding/ResumeChoice.js",
    "capabilities/worksheet-scaffolding/ScaffoldNotice.js",
    "capabilities/worksheet-scaffolding/SuggestionGroup.js",
    "capabilities/worksheet-scaffolding/SummaryBar.js",
    "capabilities/worksheet-scaffolding/SummaryPanel.js",
    "capabilities/worksheet-scaffolding/ViewHeader.js",
    "capabilities/worksheet-scaffolding/WithheldScaffoldNotice.js",
    "capabilities/worksheet-scaffolding/WorkflowStatusBanner.js",
    "capabilities/worksheet-scaffolding/styles.js",
  ];
  const serverSafeModules = [
    "index.js",
    "analytics.js",
    "capabilities/worksheet-scaffolding/worksheetAnalytics.js",
    "client.js",
    "downloads.js",
    "errors.js",
    "getResourceAdapterCapabilities.js",
    "getResourceAdapterCapabilityAvailability.js",
    "getResourceAdapterFeatureFlags.js",
    "worksheetScaffolding.js",
    "allowance.js",
    "scheduleAt.js",
    "capabilities.js",
    "publicTypes.js",
    "requestId.js",
    "onboardingTrip.js",
    "terms.js",
    "termsCopy.js",
    "teachingMaterials.js",
    "resource-document/InlineContentRenderer.js",
    "resource-document/ResourceNodeRenderer.js",
    "resource-document/styles.js",
    "capabilities/worksheet-scaffolding/workflowState.js",
    "capabilities/worksheet-scaffolding/workflowStatus.js",
    "capabilities/worksheet-scaffolding/scaffoldTips.js",
  ];

  for (const file of clientModules) {
    if (
      !readPackedFile(uiTarball, `package/dist/${file}`).startsWith('"use client";')
    ) {
      throw new Error(`dist/${file} is missing the "use client" directive.`);
    }
  }

  for (const file of serverSafeModules) {
    if (readPackedFile(uiTarball, `package/dist/${file}`).startsWith('"use client";')) {
      throw new Error(`dist/${file} must not carry the "use client" directive.`);
    }
  }

  // Nothing beyond those lists may ship. This catches both a module nobody
  // listed above and a build artefact importing packages hosts do not install
  const packedModules = listPackedFiles(uiTarball)
    .filter((path) => /^package\/dist\/.+\.js$/.test(path))
    .map((path) => path.replace("package/dist/", ""));
  const expectedModules = new Set([...clientModules, ...serverSafeModules]);
  const unexpectedModules = packedModules.filter(
    (module) => !expectedModules.has(module),
  );

  if (unexpectedModules.length > 0) {
    throw new Error(
      `Published package ships modules missing from clientModules and serverSafeModules: ${unexpectedModules.join(", ")}.`,
    );
  }

  const capabilitiesEntryPoint = join(
    temporaryDirectory,
    "node_modules/@oaknational/resource-adapter/dist/getResourceAdapterCapabilities.js",
  );
  const capabilitiesExports = await import(pathToFileURL(capabilitiesEntryPoint).href);

  if (typeof capabilitiesExports.getResourceAdapterCapabilities !== "function") {
    throw new Error(
      "Published package is missing a callable getResourceAdapterCapabilities.",
    );
  }

  // oak-components imports `next/image` without an extension, which only a
  // bundler resolves, so a module that reaches it is left to the Next build.
  function reachesOakComponents(file, seen = new Set()) {
    if (seen.has(file)) return false;
    seen.add(file);
    const source = readPackedFile(uiTarball, `package/dist/${file}`);
    if (/from "@oaknational\/oak-components"/.test(source)) return true;
    return [...source.matchAll(/from "(\.[^"]*\.js)"/g)].some(([, specifier]) =>
      reachesOakComponents(join(dirname(file), specifier).replaceAll("\\", "/"), seen),
    );
  }

  // Server code and unbundled test runners load these without a bundler.
  for (const [consumerName, directory] of [
    ["workspace", temporaryDirectory],
    ["OWA", owaTemporaryDirectory],
  ]) {
    for (const file of serverSafeModules.filter(
      (module) => !reachesOakComponents(module),
    )) {
      try {
        await import(
          pathToFileURL(
            join(directory, "node_modules/@oaknational/resource-adapter/dist", file),
          ).href
        );
      } catch (error) {
        throw new Error(
          `Published ${file} does not load in plain Node with ${consumerName} versions.`,
          { cause: error },
        );
      }
    }
  }

  console.log(`Verified package artifact: ${basename(uiTarball)}`);
} finally {
  await Promise.all([
    rm(temporaryDirectory, { force: true, recursive: true }),
    rm(zodFreeTemporaryDirectory, { force: true, recursive: true }),
    rm(owaTemporaryDirectory, { force: true, recursive: true }),
  ]);
}
