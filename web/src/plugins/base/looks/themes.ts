import { DIAGRAM_THEME_TYPE } from "../book-look/theme-types"
import { kit } from "../kit"
// 標準のテーマの組の付箋紙とシンプル。ブックにも箱 1 つにも当てられる（箱に当てたときは、箱のテーマキーだけが効く）。
// 土台のテーマキーと代表色だけを持つ。箱・リスト・線などのテーマキーのこのテーマでの値は、そのテーマキーを宣言したプラグインが themeValues に持つ

// 明るい紙の上に、淡い黄色の付箋を貼った見た目。角は小さく、影は薄く、右上の角を折り返す
export const STICKY = kit.defineTheme({
  id: "sticky",
  title: "Sticky notes",
  themeTypes: [DIAGRAM_THEME_TYPE],
  base: {
    surface: "#e9e4d8",
    paper: "#f4efe4",
    "paper-line": "rgba(70, 55, 20, 0.14)",
    "paper-shadow": "rgba(70, 55, 20, 0.2)",
    text: "#3b3524",
    hint: "rgba(59, 53, 36, 0.55)",
    line: "#b9ad8f",
    fill: "#fff3a6",
    accent: "#c2410c",
  },
  // 付箋の色違い（淡い色）
  palette: {
    primary: "#cfe2ff",
    secondary: "#e4d5ff",
    success: "#d3f0c2",
    warn: "#fff3a6",
    danger: "#ffd0da",
    muted: "#e9e3d5",
  },
})

// 白い背景に、白い箱と黒い枠線。飾りの少ない見た目で、資料に貼る・印刷する向け
export const SIMPLE = kit.defineTheme({
  id: "simple",
  title: "Simple",
  themeTypes: [DIAGRAM_THEME_TYPE],
  base: {
    surface: "#f2f2f2",
    paper: "#ffffff",
    "paper-line": "rgba(0, 0, 0, 0.2)",
    "paper-shadow": "rgba(0, 0, 0, 0.12)",
    text: "#1a1a1a",
    hint: "rgba(26, 26, 26, 0.55)",
    line: "#262626",
    fill: "#ffffff",
    accent: "#262626",
  },
  // 白い箱と黒い文字に合う、淡めの色
  palette: {
    primary: "#bfdbfe",
    secondary: "#e9d5ff",
    success: "#bbf7d0",
    warn: "#fde68a",
    danger: "#fecaca",
    muted: "#e5e7eb",
  },
})

// 凪・活版・果実は、紙と代表色を端末の明暗に合わせる。
export const CALM = kit.defineTheme({
  id: "calm",
  title: "Calm",
  themeTypes: [DIAGRAM_THEME_TYPE],
  base: {
    surface: { light: "#eaf2f5", dark: "#0b151f" },
    paper: { light: "#f8fbfc", dark: "#101e2b" },
    "paper-line": { light: "#c7d8df", dark: "#354e61" },
    "paper-shadow": "rgba(0, 0, 0, 0.16)",
    text: { light: "#163246", dark: "#ecf9ff" },
    hint: { light: "#496779", dark: "#a4becb" },
    line: { light: "#527885", dark: "#82acbc" },
    fill: { light: "#e7f3f4", dark: "#1b3646" },
    accent: { light: "#08796e", dark: "#6adac4" },
  },
  palette: {
    primary: { light: "#163c56", dark: "#9cdcec" },
    secondary: { light: "#48659d", dark: "#aec5ff" },
    success: { light: "#08796e", dark: "#6adac4" },
    warn: { light: "#945509", dark: "#ffc574" },
    danger: { light: "#b33249", dark: "#ff9caa" },
    muted: { light: "#546a7b", dark: "#b0c7d8" },
  },
})

export const LETTERPRESS = kit.defineTheme({
  id: "letterpress",
  title: "Letterpress",
  themeTypes: [DIAGRAM_THEME_TYPE],
  base: {
    surface: { light: "#eee7d9", dark: "#161512" },
    paper: { light: "#fffaf0", dark: "#211f1b" },
    "paper-line": { light: "#e1d6be", dark: "#494132" },
    "paper-shadow": "rgba(0, 0, 0, 0.16)",
    text: { light: "#302c28", dark: "#fff2db" },
    hint: { light: "#72614f", dark: "#c6bba6" },
    line: { light: "#493e34", dark: "#d9c7aa" },
    fill: { light: "#fffaf0", dark: "#211f1b" },
    accent: { light: "#b23922", dark: "#ff886a" },
  },
  palette: {
    primary: { light: "#b23922", dark: "#ff886a" },
    secondary: { light: "#35312e", dark: "#fff1d6" },
    success: { light: "#356256", dark: "#99ceba" },
    warn: { light: "#975906", dark: "#ffcc68" },
    danger: { light: "#912542", dark: "#ff9fb3" },
    muted: { light: "#725436", dark: "#edbe82" },
  },
})

export const FRUIT = kit.defineTheme({
  id: "fruit",
  title: "Fruit",
  themeTypes: [DIAGRAM_THEME_TYPE],
  base: {
    surface: { light: "#f7eff5", dark: "#191521" },
    paper: { light: "#fffdfb", dark: "#241d31" },
    "paper-line": { light: "#e4dbec", dark: "#493b59" },
    "paper-shadow": "rgba(0, 0, 0, 0.16)",
    text: { light: "#352749", dark: "#fff5ff" },
    hint: { light: "#71617f", dark: "#ccbbdc" },
    line: { light: "#847593", dark: "#c3aed4" },
    fill: { light: "#ece5fc", dark: "#473662" },
    accent: { light: "#7842b6", dark: "#c6a2ff" },
  },
  palette: {
    primary: { light: "#c7adff", dark: "#c6a2ff" },
    secondary: { light: "#ffc4a2", dark: "#ffbca4" },
    success: { light: "#a8e5ce", dark: "#85dcc5" },
    warn: { light: "#fce192", dark: "#fbe290" },
    danger: { light: "#ffa9be", dark: "#ffa0ba" },
    muted: { light: "#ded9f8", dark: "#cec4ef" },
  },
})
