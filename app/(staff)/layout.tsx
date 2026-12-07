"use client";
import { AppShell } from "@/components/app-shell";
import { ChangePasswordScreen } from "@/components/change-password-screen";
import { SignInScreen } from "@/components/sign-in-screen";
import { useState } from "react";
import { useSession } from "@/components/use-session";
import { ViewChooser } from "@/components/view-chooser";

/** Every signed-in page: the sign-in screen until someone signs in, then the menus (AppShell) around the page. */
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, signedOut } = useSession({ watch: true });
  // An administrator reopening "Where to?" from the breadcrumb. Closed again once the new choice arrives.
  const [choosing, setChoosing] = useState<string | null>(null);
  // Nothing flashes while the session is checked: the backdrop alone, then sign-in or the app.
  if (loading) return <main className="theme-auto sign-in-backdrop min-h-dvh" aria-busy="true" />;
  if (!user) return <SignInScreen notice={signedOut ? "Your session ended. Sign in again." : undefined} />;
  if (user.mustChangePassword) return <ChangePasswordScreen user={user} />;
  // Design option C: an administrator chooses an institution (or a center, or all) after each sign-in.
  const view = user.view;
  const viewKey = view ? `${view.chosen}:${view.institutionId ?? "all"}:${view.centerId ?? ""}` : "staff";
  if (view && (!view.chosen || choosing === viewKey)) return <ViewChooser current={view} onBack={view.chosen ? () => setChoosing(null) : undefined} />;
  // Keyed by the choice, so every screen (and the 30 s pulse) starts afresh with the new institution's data.
  return <AppShell key={viewKey} user={user} onChooseView={view ? () => setChoosing(viewKey) : undefined}>{children}</AppShell>;
}
