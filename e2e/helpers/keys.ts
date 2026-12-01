// キーの名前: 画面がメニューや吹き出しに出すキーの名前は OS で違う（Mac は記号を並べ、ほかは + でつなぐ）。
// 押すほうは Playwright の ControlOrMeta で、OS に合わせて Command か Ctrl を押す。
// 期待値は画面の関数を使わずにここで書く（画面の出し方が変わったら、テストで気づく）

const MAC_SYMBOLS: Record<string, string> = { Mod: "⌘", Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Backspace: "⌫" }

// キーバインドの書き方のキー（Mod+X・Shift+D など）の、画面に出る名前（Mac は ⌘X・⇧D、ほかは Ctrl+X・Shift+D）
export function keyLabel(key: string): string {
  const parts = key.split("+")
  return process.platform === "darwin"
    ? parts.map(p => MAC_SYMBOLS[p] ?? p).join("")
    : parts.map(p => (p === "Mod" ? "Ctrl" : p)).join("+")
}

// テキストエリアの頭と終わりへカーソルを送るキー。Mac の Chrome は ⌘Home・⌘End では動かず、⌘↑・⌘↓ で動く
export const TO_TEXT_START = process.platform === "darwin" ? "Meta+ArrowUp" : "Control+Home"
export const TO_TEXT_END = process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End"

// 行の終わりへカーソルを送るキー。Mac の Safari は書く枠（contenteditable）の中で End では動かないので、Mac では ⌘→ を押す
export const TO_LINE_END = process.platform === "darwin" ? "Meta+ArrowRight" : "End"
