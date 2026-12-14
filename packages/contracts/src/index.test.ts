import { describe, expect, it, vi } from "vitest";
import type { ResourceDocument } from "@oaknational/resource-document";

import {
  lessonContextSchema,
  parseResourceAdapterApiContractVersion,
  resourceAdapterApiContractVersion,
  resourceAdapterCapabilitiesResponseSchema,
} from "./index.js";
import { internalRouter, type WorksheetScaffoldingService } from "./internal-server.js";
import { hostRouter } from "./server.js";

const fullAllowance = { get: () => Promise.resolve({ tier: "full" } as const) };

const terms = {
  get: () => Promise.resolve({ accepted: true }),
  accept: () => Promise.resolve({ accepted: true }),
} as const;

const readyAccount = { state: "ready", tier: "full", inCopyrightRegion: true } as const;

const sourceDocument: ResourceDocument = {
  schemaVersion: "0.1",
  id: "oak:worksheet:adding-fractions:pupil",
  profile: "worksheet.v0",
  language: "en-GB",
  metadata: { title: "Adding fractions" },
  content: [],
  answers: [],
  assets: [],
  provenance: {
    source: { system: "oak", id: "adding-fractions" },
    producer: { name: "test", version: "1" },
  },
  diagnostics: [],
};

const worksheetScaffolding = {
  prepareExport: () => Promise.resolve(null),
  accept: () => Promise.resolve(null),
  applySuggestion: () => Promise.resolve(null),
  get: () => Promise.resolve(null),
  open: () => Promise.resolve(null),
  remove: () => Promise.resolve(null),
  retryTransformation: () => Promise.resolve(null),
  retrySuggestions: () => Promise.resolve(null),
  dismiss: () => Promise.resolve(null),
  undo: () => Promise.resolve(null),
};

const internalTeacher = {
  organisationId: "org-123",
  teacherId: "teacher-456",
} as const;
const adaptationId = "11111111-1111-4111-8111-111111111111";
const attemptId = "22222222-2222-4222-8222-222222222222";
const suggestionId = "33333333-3333-4333-8333-333333333333";
const requestId = "44444444-4444-4444-8444-444444444444";
const worksheetState = {
  adaptationId,
  modelWorkBlocked: null,
  resourceDocumentId: attemptId,
  downloadAvailability: "original",
  document: sourceDocument,
  job: null,
  pendingReview: null,
  suggestions: [],
  withheld: null,
  scaffoldNames: {},
} as const;
type InternalCaller = ReturnType<typeof internalRouter.createCaller>;

describe("Resource Adapter API contracts", () => {
  it.each([
    ["1", 1],
    ["42", 42],
    [null, null],
    ["", null],
    ["01", null],
    ["1.0", null],
    ["1beta", null],
    [" 1", null],
    ["9007199254740992", null],
  ])("parses API contract version header %j as %j", (value, expected) => {
    expect(parseResourceAdapterApiContractVersion(value)).toBe(expected);
  });

  it("accepts a representative lesson context", () => {
    expect(
      lessonContextSchema.parse({
        lessonSlug: "adding-fractions",
        programmeSlug: "ks2-maths",
        title: "Adding fractions",
        subjectSlug: "maths",
        keyStageSlug: "ks2",
        yearGroupSlug: "year-6",
        availableResources: ["worksheet"],
      }),
    ).toMatchObject({ title: "Adding fractions" });
  });

  it("accepts a capability response", () => {
    expect(
      resourceAdapterCapabilitiesResponseSchema.parse({
        account: readyAccount,
        capabilities: [
          {
            id: "worksheetScaffolding",
            label: "Adapt worksheet",
            resourceType: "worksheet",
          },
        ],
        available: true,
        teachingMaterials: [],
      }),
    ).toMatchObject({
      capabilities: [{ id: "worksheetScaffolding" }],
    });
  });

  it("accepts a capability introduced after this package version", () => {
    expect(
      resourceAdapterCapabilitiesResponseSchema.parse({
        account: readyAccount,
        capabilities: [
          {
            id: "future-adapter",
            label: "A future adapter",
            resourceType: "worksheet",
          },
        ],
        available: true,
        teachingMaterials: [],
      }),
    ).toMatchObject({ capabilities: [{ id: "future-adapter" }] });
  });

  describe("Public API (hostRouter)", () => {
    it("calls the capabilities service through the typed router", async () => {
      const caller = hostRouter.createCaller({
        apiContractVersion: resourceAdapterApiContractVersion,
        authenticatedTeacher: {
          organisationId: "org-123",
          teacherId: "teacher-456",
        },
        capabilities: {
          getCapabilities: () => ({
            account: readyAccount,
            capabilities: [
              {
                id: "worksheetScaffolding",
                label: "Adapt worksheet",
                resourceType: "worksheet",
              },
            ],
            available: true,
            teachingMaterials: ["additional-glossary"],
          }),
          hasCapabilities: () => ({ available: true, teachingMaterials: [] }),
        },
      });

      await expect(
        caller.capabilities.get({
          lessonSlug: "adding-fractions",
          programmeSlug: "ks2-maths",
          title: "Adding fractions",
          subjectSlug: "maths",
          keyStageSlug: "ks2",
          yearGroupSlug: "year-6",
          availableResources: ["worksheet"],
        }),
      ).resolves.toMatchObject({ capabilities: [{ id: "worksheetScaffolding" }] });
    });

    it("rejects an unsupported API contract version", async () => {
      const caller = hostRouter.createCaller({
        apiContractVersion: 999,
        authenticatedTeacher: {
          organisationId: "org-123",
          teacherId: "teacher-456",
        },
        capabilities: {
          getCapabilities: () => ({
            account: readyAccount,
            capabilities: [],
            available: false,
            teachingMaterials: [],
          }),
          hasCapabilities: () => ({ available: false, teachingMaterials: [] }),
        },
      });

      await expect(
        caller.capabilities.get({
          lessonSlug: "adding-fractions",
          programmeSlug: "ks2-maths",
          title: "Adding fractions",
          subjectSlug: "maths",
          keyStageSlug: "ks2",
          yearGroupSlug: "year-6",
          availableResources: ["worksheet"],
        }),
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    });

    it("answers capability availability without authentication", async () => {
      const caller = hostRouter.createCaller({
        apiContractVersion: resourceAdapterApiContractVersion,
        authenticatedTeacher: null,
        capabilities: {
          getCapabilities: () => ({
            account: readyAccount,
            capabilities: [],
            available: false,
            teachingMaterials: [],
          }),
          hasCapabilities: () => ({ available: true, teachingMaterials: [] }),
        },
      });

      await expect(
        caller.capabilities.available({
          lessonSlug: "adding-fractions",
          programmeSlug: "ks2-maths",
          title: "Adding fractions",
          subjectSlug: "maths",
          keyStageSlug: "ks2",
          yearGroupSlug: "year-6",
          availableResources: ["worksheet"],
          supportedCapabilityIds: ["worksheetScaffolding"],
        }),
      ).resolves.toEqual({ available: true, teachingMaterials: [] });
    });

    it("still version-guards capability availability", async () => {
      const caller = hostRouter.createCaller({
        apiContractVersion: 999,
        authenticatedTeacher: null,
        capabilities: {
          getCapabilities: () => ({
            account: readyAccount,
            capabilities: [],
            available: false,
            teachingMaterials: [],
          }),
          hasCapabilities: () => ({ available: true, teachingMaterials: [] }),
        },
      });

      await expect(
        caller.capabilities.available({
          lessonSlug: "adding-fractions",
          programmeSlug: "ks2-maths",
          title: "Adding fractions",
          subjectSlug: "maths",
          keyStageSlug: "ks2",
          yearGroupSlug: "year-6",
          availableResources: ["worksheet"],
        }),
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    });

    it("rejects an unauthenticated request with UNAUTHORIZED", async () => {
      const caller = hostRouter.createCaller({
        apiContractVersion: resourceAdapterApiContractVersion,
        authenticatedTeacher: null,
        capabilities: {
          getCapabilities: () => ({
            account: readyAccount,
            capabilities: [],
            available: false,
            teachingMaterials: [],
          }),
          hasCapabilities: () => ({ available: false, teachingMaterials: [] }),
        },
      });

      await expect(
        caller.capabilities.get({
          lessonSlug: "adding-fractions",
          programmeSlug: "ks2-maths",
          title: "Adding fractions",
          subjectSlug: "maths",
          keyStageSlug: "ks2",
          yearGroupSlug: "year-6",
          availableResources: ["worksheet"],
        }),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    });
  });

  describe("Internal API (internalRouter)", () => {
    function callerWithWorksheet(
      overrides: Partial<WorksheetScaffoldingService> = {},
    ): InternalCaller {
      return internalRouter.createCaller({
        authenticatedTeacher: internalTeacher,
        allowance: fullAllowance,
        terms,
        featureFlags: { getEnabledFlags: () => [] },
        worksheetScaffolding: { ...worksheetScaffolding, ...overrides },
      });
    }

    it("rejects a service document that does not match the schema", async () => {
      const caller = callerWithWorksheet({
        get: async () => ({
          ...worksheetState,
          document: { id: "not-a-document" } as unknown as ResourceDocument,
        }),
      });

      await expect(
        caller.worksheetScaffolding.get({ adaptationId }),
      ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    });

    it("prepares exports with database identity and authenticated ownership", async () => {
      const prepareExport = vi.fn().mockResolvedValue({ artifactId: suggestionId });
      const request = {
        adaptationId,
        resourceDocumentId: attemptId,
        format: "docx" as const,
        variant: "original" as const,
      };
      await expect(
        callerWithWorksheet({ prepareExport }).worksheetScaffolding.prepareExport(
          request,
        ),
      ).resolves.toEqual({ artifactId: suggestionId });
      expect(prepareExport).toHaveBeenCalledWith(request, internalTeacher);
      await expect(
        callerWithWorksheet({ prepareExport }).worksheetScaffolding.prepareExport({
          ...request,
          document: sourceDocument,
        } as typeof request),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(prepareExport).toHaveBeenCalledOnce();
    });

    it("refuses unauthenticated exports and hides missing or foreign adaptations", async () => {
      const prepareExport = vi.fn().mockResolvedValue(null);
      const request = {
        adaptationId,
        resourceDocumentId: attemptId,
        format: "docx" as const,
        variant: "original" as const,
      };
      const anonymous = internalRouter.createCaller({
        authenticatedTeacher: null,
        allowance: fullAllowance,
        terms,
        featureFlags: { getEnabledFlags: () => [] },
        worksheetScaffolding: { ...worksheetScaffolding, prepareExport },
      });
      await expect(
        anonymous.worksheetScaffolding.prepareExport(request),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      expect(prepareExport).not.toHaveBeenCalled();
      await expect(
        callerWithWorksheet({ prepareExport }).worksheetScaffolding.prepareExport(
          request,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("calls the terms service through the typed router", async () => {
      const get = vi.fn().mockResolvedValue({ accepted: false });
      const accept = vi.fn().mockResolvedValue({ accepted: true });
      const caller = internalRouter.createCaller({
        authenticatedTeacher: internalTeacher,
        allowance: fullAllowance,
        terms: { get, accept },
        featureFlags: { getEnabledFlags: () => [] },
        worksheetScaffolding,
      });

      await expect(caller.terms.get()).resolves.toEqual({ accepted: false });
      await expect(caller.terms.accept({ version: 1 })).resolves.toEqual({
        accepted: true,
      });
      expect(get).toHaveBeenCalledWith(internalTeacher);
      expect(accept).toHaveBeenCalledWith({ version: 1 }, internalTeacher);
    });

    it("calls the feature flags service through the typed router", async () => {
      const caller = internalRouter.createCaller({
        authenticatedTeacher: {
          organisationId: "org-123",
          teacherId: "teacher-456",
        },
        allowance: fullAllowance,
        terms,
        featureFlags: {
          getEnabledFlags: () => ["feature-flags-smoke-test-enabled"],
        },
        worksheetScaffolding,
      });

      await expect(caller.featureFlags.get()).resolves.toEqual([
        "feature-flags-smoke-test-enabled",
      ]);
    });

    it.each([
      {
        invoke: (caller: InternalCaller) =>
          caller.worksheetScaffolding.accept({ adaptationId, attemptId }),
        name: "accept",
        request: { adaptationId, attemptId },
        service: "accept" as const,
      },
      {
        invoke: (caller: InternalCaller) =>
          caller.worksheetScaffolding.applySuggestion({ adaptationId, suggestionId }),
        name: "applySuggestion",
        request: { adaptationId, suggestionId },
        service: "applySuggestion" as const,
      },
      {
        invoke: (caller: InternalCaller) =>
          caller.worksheetScaffolding.get({ adaptationId }),
        name: "get",
        request: { adaptationId },
        service: "get" as const,
      },
      {
        invoke: (caller: InternalCaller) =>
          caller.worksheetScaffolding.remove({
            adaptationId,
            contributionId: suggestionId,
          }),
        name: "remove",
        request: { adaptationId, contributionId: suggestionId },
        service: "remove" as const,
      },
      {
        invoke: (caller: InternalCaller) =>
          caller.worksheetScaffolding.retryTransformation({
            adaptationId,
            attemptId,
            requestId,
          }),
        name: "retryTransformation",
        request: { adaptationId, attemptId, requestId },
        service: "retryTransformation" as const,
      },
      {
        invoke: (caller: InternalCaller) =>
          caller.worksheetScaffolding.retrySuggestions({ adaptationId, requestId }),
        name: "retrySuggestions",
        request: { adaptationId, requestId },
        service: "retrySuggestions" as const,
      },
      {
        invoke: (caller: InternalCaller) =>
          caller.worksheetScaffolding.dismiss({
            adaptationId,
            targetBlockId: "question-1",
          }),
        name: "dismiss",
        request: { adaptationId, targetBlockId: "question-1" },
        service: "dismiss" as const,
      },
      {
        invoke: (caller: InternalCaller) =>
          caller.worksheetScaffolding.undo({ adaptationId, attemptId }),
        name: "undo",
        request: { adaptationId, attemptId },
        service: "undo" as const,
      },
    ])(
      "routes worksheet scaffolding $name with its authenticated target",
      async (entry) => {
        const handler = vi.fn().mockResolvedValue(worksheetState);
        const caller = callerWithWorksheet({ [entry.service]: handler });

        await expect(entry.invoke(caller)).resolves.toEqual(worksheetState);
        expect(handler).toHaveBeenCalledWith(entry.request, internalTeacher);
      },
    );

    it("maps a missing worksheet adaptation to NOT_FOUND", async () => {
      const caller = callerWithWorksheet({ accept: () => Promise.resolve(null) });

      await expect(
        caller.worksheetScaffolding.accept({ adaptationId, attemptId }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("rejects an unauthenticated request with UNAUTHORIZED", async () => {
      const caller = internalRouter.createCaller({
        authenticatedTeacher: null,
        allowance: fullAllowance,
        terms,
        featureFlags: {
          getEnabledFlags: () => [],
        },
        worksheetScaffolding,
      });

      await expect(caller.featureFlags.get()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });
  });
});
