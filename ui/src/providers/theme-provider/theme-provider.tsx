import { createContext, type PropsWithChildren, useContext, useEffect, useMemo, useState } from "react"

export type ThemeOption = "light" | "dark" | "system"

const STORAGE_KEY = "pb_dashboard_theme"

const ThemeContext = createContext<{
  theme: ThemeOption
  value: "light" | "dark"
  setTheme: (theme: ThemeOption) => void
} | null>(null)

const systemDark = window.matchMedia("(prefers-color-scheme: dark)")

export const ThemeProvider = ({ children }: PropsWithChildren) => {
  const [theme, setTheme] = useState<ThemeOption>(() => (localStorage.getItem(STORAGE_KEY) as ThemeOption) || "light")
  const [isSystemDark, setIsSystemDark] = useState(systemDark.matches)

  useEffect(() => {
    const onChange = () => setIsSystemDark(systemDark.matches)
    systemDark.addEventListener("change", onChange)
    return () => systemDark.removeEventListener("change", onChange)
  }, [])

  const value = theme === "system" ? (isSystemDark ? "dark" : "light") : theme

  useEffect(() => {
    document.documentElement.classList.toggle("dark", value === "dark")
    document.documentElement.style.colorScheme = value
  }, [value])

  const context = useMemo(
    () => ({
      theme,
      value: value as "light" | "dark",
      setTheme: (next: ThemeOption) => {
        localStorage.setItem(STORAGE_KEY, next)
        setTheme(next)
      },
    }),
    [theme, value]
  )

  return <ThemeContext.Provider value={context}>{children}</ThemeContext.Provider>
}

export const useTheme = () => {
  const context = useContext(ThemeContext)
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider")
  }
  return context
}
