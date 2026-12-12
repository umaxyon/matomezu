// リストの台紙と、その上の文字の色を置く CSS 変数（--mount・--ink）。リストの要素にいつも置き、ビューの CSS と AI に見せる色（list.ts の aiPaint）がこれを使う。
// 台紙は、色（color）を当てていればその色（--list-mount）、無ければ塗りにテーマの台紙の色を混ぜた色。台紙の上の文字（見出し・「＋」）は、色を当てていれば色に合わせた色（--list-ink）、無ければテーマの文字の色。
// 行の見せ方が罫線（rules）のときは台紙を塗らず、見出しの字と太線を、色を当てていればその色（--list-own-accent）、無ければテーマの色（--list-accent）で描く。
// 色の塗りと文字の色は base の colorPaint。行のカードはテーマの地のまま（台紙とカードの差で行を見分けられるように）
import { colorPaint } from "../../base"

export const LIST_MOUNT =
  "var(--list-mount, color-mix(in srgb, var(--list-fill), var(--list-mount-tint) var(--list-mount-mix)))"
const LIST_INK = "var(--list-ink, var(--list-text))"

export function listPaintVars(color: string | undefined): Record<string, string> {
  const own = (() => {
    if (color === undefined) return {}
    const { fill, ink } = colorPaint(color)
    return { "--list-mount": fill, "--list-own-accent": fill, ...(ink ? { "--list-ink": ink } : {}) }
  })()
  return { "--mount": LIST_MOUNT, "--ink": LIST_INK, ...own }
}
