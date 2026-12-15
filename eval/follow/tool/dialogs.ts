// 追従を比べる道具の、AI のプログラムの画面に出た問いの見分け方。テストが読むので、試し場を立てる物を import しない
export interface Dialog {
  kind: "start" | "model" | "permission" | "other"
  asks: string // 問いの文（選択肢より上の数行）
  keys: string[] // 進め方（順に送るキー）
}

// 画面に出ている、AI のプログラムが利用者に選ばせる問い（無ければ undefined）。
// 進めるのは、起動のときの問い（start）と、道具を使ってよいかの問い（permission）だけ。知らない画面（other）は、利用者の設定を書き換える物かもしれないので、Esc で閉じる
export function dialogOf(screen: string): Dialog | undefined {
  const rows = screen.split("\n").map(r => r.trimEnd())
  const has = (re: RegExp) => rows.some(r => re.test(r))
  // Claude Code の起動の問い: フォルダの信頼（初めは「No, exit」を指す）と、作業フォルダの外の指示の md（利用者の物）を読み込むか（No のまま）
  if (has(/Yes, I trust this folder/)) return { kind: "start", asks: "trust", keys: [...(has(/❯\s*No, exit/) ? ["Down"] : []), "Enter"] }
  if (has(/Allow external CLAUDE\.md file imports\?/)) return { kind: "start", asks: "imports", keys: ["Enter"] }
  if (has(/Hooks need review/)) return { kind: "start", asks: "hooks", keys: ["2", "Enter"] }

  // 選択肢の並び: 印（› ❯）の付いた行が、画面の下の半分にあり、すぐ下か上にも選択肢か、決めるキーの案内がある
  const chosen = rows.reduce((at, r, i) => (/^\s*[›❯]\s*\S/.test(r) ? i : at), -1)
  const guide = has(/enter to (confirm|submit|select)|esc to (cancel|disable)|press enter to confirm/i)
  if (chosen < 0 || !guide) return undefined
  const first = rows.findIndex((r, i) => i > chosen - 8 && /^\s*(?:[›❯]\s*)?1\.\s/.test(r))
  const top = first >= 0 ? Math.min(first, chosen) : chosen
  const asks = rows
    .slice(Math.max(0, top - 12), top)
    .map(r => r.trim())
    .filter(r => r !== "" && !/^[─━]+$/.test(r))
    .join(" / ")
  if (has(/Switch to .* for lower credit usage/)) return { kind: "model", asks, keys: ["Down", "Enter"] }
  if (has(/Would you like to (run the following command|make the following edits)|Allow the .* MCP server to run tool|Do you want to (proceed|make this edit|create|allow)/i))
    return { kind: "permission", asks, keys: ["Enter"] }
  return { kind: "other", asks, keys: ["Escape"] }
}
