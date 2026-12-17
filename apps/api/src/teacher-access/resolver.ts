import { clerkClient } from "@clerk/nextjs/server";
import { raLogger, redactedError } from "@oaknational/resource-adapter-logger";

import { isProductionDeployment } from "../environment";
import { teacherAccessFromClerkUser, type TeacherAccess } from "./access";

export type TeacherAccessResolver = Readonly<{
  resolve: (teacherId: string) => Promise<TeacherAccess>;
  /**
   * Looks up again before a teacher is refused, so a new grant applies at once.
   * Falls back to the cached access if the lookup fails, so the refusal stands.
   */
  recheck: (teacherId: string) => Promise<TeacherAccess>;
  /** Drops the cached access, so the next request looks the teacher up. */
  forget: (teacherId: string) => void;
}>;

type LookUp = (teacherId: string) => Promise<TeacherAccess>;

export const lookUpTeacherAccessInClerk: LookUp = async (teacherId) => {
  try {
    const user = await (await clerkClient()).users.getUser(teacherId);
    return teacherAccessFromClerkUser(user);
  } catch (error) {
    throw new Error("The teacher's access could not be looked up.", { cause: error });
  }
};

const TTL_MS = 10 * 60 * 1000;

const log = raLogger("auth");

type CacheEntry = Readonly<{ access: TeacherAccess; expiresAt: number }>;

export function createCachedTeacherAccessResolver(
  lookUp: LookUp,
  {
    now = Date.now,
    report = (error) =>
      log.error(redactedError(error, new Error("Teacher access recheck failed.")), {
        report: true,
      }),
    ttlMs = TTL_MS,
  }: { now?: () => number; report?: (error: unknown) => void; ttlMs?: number } = {},
): TeacherAccessResolver {
  // Every entry gets the same TTL, so insertion order is expiry order. That only
  // holds if an entry is deleted before it is set again.
  const entries = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<TeacherAccess>>();

  function evictExpired(at: number) {
    for (const [teacherId, entry] of entries) {
      if (entry.expiresAt > at) {
        return;
      }
      entries.delete(teacherId);
    }
  }

  function lookUpAndCache(teacherId: string): Promise<TeacherAccess> {
    evictExpired(now());
    const pending = inFlight.get(teacherId);
    if (pending !== undefined) return pending;
    const access: Promise<TeacherAccess> = lookUp(teacherId)
      .then((value) => {
        // A lookup started before `forget` must not refill the cache.
        if (inFlight.get(teacherId) !== access) {
          return value;
        }
        entries.delete(teacherId);
        // Uncached until onboarded with the terms accepted, so the first request
        // after either sees it.
        if (value.onboarded && value.termsAccepted) {
          entries.set(teacherId, { access: value, expiresAt: now() + ttlMs });
        }
        return value;
      })
      .finally(() => {
        if (inFlight.get(teacherId) === access) {
          inFlight.delete(teacherId);
        }
      });
    inFlight.set(teacherId, access);
    return access;
  }

  return {
    resolve(teacherId) {
      const entry = entries.get(teacherId);
      return entry !== undefined && entry.expiresAt > now()
        ? Promise.resolve(entry.access)
        : lookUpAndCache(teacherId);
    },
    async recheck(teacherId) {
      const cached = entries.get(teacherId);
      try {
        return await lookUpAndCache(teacherId);
      } catch (error) {
        if (cached === undefined || cached.expiresAt <= now()) {
          throw error;
        }
        report(error);
        return cached.access;
      }
    },
    forget(teacherId) {
      entries.delete(teacherId);
      inFlight.delete(teacherId);
    },
  };
}

// Short outside production, so a test account's changed metadata shows within seconds.
export const teacherAccessResolver = createCachedTeacherAccessResolver(
  lookUpTeacherAccessInClerk,
  { ttlMs: isProductionDeployment() ? TTL_MS : 10 * 1000 },
);
