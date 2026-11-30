import { SignIn } from "@clerk/nextjs";
import type { Metadata } from "next";

import { SiteHeader } from "../../_components/shared";
import shared from "../../_components/shared/shared.module.css";

export const metadata: Metadata = {
  title: "Sign in | Resource Adapter harness",
};

// Clerk returns here to finish a Google or Microsoft sign-in, at
// `/sign-in#/sso-callback`, so the route must catch every path below it.
export default function SignInPage() {
  return (
    <>
      <SiteHeader />
      <main className={shared.main} id="main-content">
        <SignIn withSignUp />
      </main>
    </>
  );
}
