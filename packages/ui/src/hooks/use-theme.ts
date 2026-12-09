import { useCallback, useSyncExternalStore } from "react"

import {
  type ResolvedTheme,
  readThemePreference,
  resolveTheme,
  subscribeToTheme,
  type ThemePreference,
  writeThemePreference,
} from "@proply/ui/lib/theme"

const SNAPSHOT_SEPARATOR = ":"
const SERVER_SNAPSHOT = `system${SNAPSHOT_SEPARATOR}light`

function getSnapshot(): string {
  const preference = readThemePreference()
  return `${preference}${SNAPSHOT_SEPARATOR}${resolveTheme(preference)}`
}

export interface UseThemeResult {
  preference: ThemePreference
  resolvedTheme: ResolvedTheme
  setPreference: (preference: ThemePreference) => void
}

export function useTheme(): UseThemeResult {
  const snapshot = useSyncExternalStore(subscribeToTheme, getSnapshot, () => SERVER_SNAPSHOT)
  const [preference, resolved] = snapshot.split(SNAPSHOT_SEPARATOR)
  const setPreference = useCallback((next: ThemePreference) => writeThemePreference(next), [])
  return {
    preference: preference === "light" || preference === "dark" ? preference : "system",
    resolvedTheme: resolved === "dark" ? "dark" : "light",
    setPreference,
  }
}
