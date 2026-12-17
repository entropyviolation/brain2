/**
 * lib/language-tutor/open.ts — Open the tutor from Language study
 *
 * One workspace. The widget remembers which language to open. Installing the
 * template is the first visit. After that, the same room opens again.
 */

import { APP_NAV_KEYS, writeStoredId, writeStoredTab } from "@/lib/app-navigation"
import { useModulesStore } from "@/lib/modules-store"
import { COGS_NAV_RESTORE_EVENT } from "@/lib/screen-location"
import { isTutorLang, type TutorLang } from "@/lib/language-tutor/languages"

const FOCUS_KEY = "brain2-tutor-focus"

export function readTutorFocus(): TutorLang | null {
  if (typeof window === "undefined") return null
  try {
    const value = window.sessionStorage.getItem(FOCUS_KEY)
    return isTutorLang(value) ? value : null
  } catch {
    return null
  }
}

export function clearTutorFocus(): void {
  try {
    window.sessionStorage.removeItem(FOCUS_KEY)
  } catch {
    // The room still opens on the language it already had.
  }
}

export async function openLanguageTutor(lang: TutorLang): Promise<void> {
  if (typeof window === "undefined") return
  const { instantiateModuleTemplate } = await import("@/lib/module-templates")
  const modules = useModulesStore.getState().modules
  let found = modules.find((mod) => mod.templateId === "language-tutor" && mod.kind !== "widget")
  if (!found) {
    const id = instantiateModuleTemplate("language-tutor")
    found = useModulesStore.getState().modules.find((mod) => mod.id === id)
  }
  if (!found) return
  try {
    window.sessionStorage.setItem(FOCUS_KEY, lang)
  } catch {
    // The room opens on its last language.
  }
  writeStoredId(APP_NAV_KEYS.modulesWorkspaceId, found.id)
  writeStoredTab(APP_NAV_KEYS.appTab, "modules")
  window.dispatchEvent(new CustomEvent(COGS_NAV_RESTORE_EVENT))
}
