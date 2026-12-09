export type ThemePreference = "system" | "light" | "dark"
export type ResolvedTheme = "light" | "dark"

export const THEME_STORAGE_KEY = "proply-theme"
export const THEME_CHANGE_EVENT = "proply-theme-change"

const DARK_QUERY = "(prefers-color-scheme: dark)"
const PREFERENCES: ThemePreference[] = ["system", "light", "dark"]

function isThemePreference(value: unknown): value is ThemePreference {
  return PREFERENCES.some((preference) => preference === value)
}

export function readThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isThemePreference(stored) ? stored : "system"
  } catch {
    return "system"
  }
}

export function systemTheme(): ResolvedTheme {
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light"
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  return preference === "system" ? systemTheme() : preference
}

export function applyTheme(preference: ThemePreference): void {
  const resolved = resolveTheme(preference)
  const root = document.documentElement
  root.classList.toggle("dark", resolved === "dark")
  root.style.colorScheme = resolved
}

export function writeThemePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    return
  } finally {
    applyTheme(preference)
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT))
  }
}

export function subscribeToTheme(onChange: () => void): () => void {
  const media = window.matchMedia(DARK_QUERY)
  const handleChange = () => {
    applyTheme(readThemePreference())
    onChange()
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) handleChange()
  }
  media.addEventListener("change", handleChange)
  window.addEventListener("storage", handleStorage)
  window.addEventListener(THEME_CHANGE_EVENT, onChange)
  return () => {
    media.removeEventListener("change", handleChange)
    window.removeEventListener("storage", handleStorage)
    window.removeEventListener(THEME_CHANGE_EVENT, onChange)
  }
}

export const THEME_BOOT_SCRIPT = `(function(){try{var p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var d=p==="dark"||((p!=="light")&&window.matchMedia(${JSON.stringify(DARK_QUERY)}).matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";}catch(e){}})();`
