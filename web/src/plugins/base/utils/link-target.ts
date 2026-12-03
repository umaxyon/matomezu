// 描いた文書（マークダウン・HTML のページ）のリンクの行き先: 決まった形のほかの URL を開かないよう、開いてよい物だけを選ぶ。
// http・https・mailto は新しいタブで開き、# で始まる物は同じ文書の中の所へ飛ぶ。ほかは開かない
export type LinkTarget = { kind: "open"; url: string } | { kind: "fragment"; fragment: string } | { kind: "none" }

const OPENS = /^(?:https?|mailto):/i

export function linkTarget(url: string): LinkTarget {
  if (url.startsWith("#")) return { kind: "fragment", fragment: fragmentName(url.slice(1)) }
  return OPENS.test(url) ? { kind: "open", url } : { kind: "none" }
}

// #… のフラグメント（%xx は戻す。戻せなければそのまま）
function fragmentName(name: string): string {
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}
