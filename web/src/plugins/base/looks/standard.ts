import { kit } from "../kit"
// 標準のテーマ: 既定の紙は白。紙の色を暗くしたときは字と線を明るくする

export const STANDARD = kit.defineTheme({
  id: "standard",
  title: "Standard",
  themeTypes: "all", // どのページのタイプにも向く
  base: {
    surface: { light: "#f6f6f8", dark: "#181820" },
    paper: "#ffffff",
    "paper-line": { light: "rgba(0, 0, 0, 0.12)", dark: "rgba(255, 255, 255, 0.12)" },
    "paper-shadow": { light: "rgba(0, 0, 0, 0.18)", dark: "rgba(0, 0, 0, 0.4)" },
    text: { light: "#1b1b1f", dark: "#dedee8" },
    hint: { light: "rgba(40, 40, 50, 0.55)", dark: "#aaaaba" },
    line: { light: "#3a3a40", dark: "#9696aa" },
    fill: { light: "#ffffff", dark: "#282834" },
    accent: { light: "#6d4bd8", dark: "#b9a4ff" },
  },
  palette: {
    primary: "#3b82f6",
    secondary: "#a855f7",
    success: "#22c55e",
    warn: "#eab308",
    danger: "#ef4444",
    muted: "#64748b",
  },
})
