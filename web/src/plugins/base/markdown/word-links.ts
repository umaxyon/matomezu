// 文中の言葉をリンクにする（原文は変えない）: 原文の文字から「リンクにする所」の一覧（WordLink。原文の中の位置・長さ・行き先）だけを作り、描くときに文字を割る。
// 文書は作り直さず、持つのは一覧だけ。探すのはプラグインが渡す関数（WordFinder。文字 → 言葉の見つかった所）で、読んだ文書の普通の文字（text）の見える字を探す
// （コード・既存のリンク・画像・脚注の参照の中は探さない）。見つかった所は、見える字と原文の対応（runs）で原文の位置に直す。
// エスケープ・文字参照の置き換えはまるごと入れ、置き換えの字の途中で始まる・終わる所はリンクにしない
import type { MarkdownBlock, MarkdownDocument, MarkdownInline, MarkdownRun } from "./parse"
import { isSameRun, NO_PART, sourceRangeOf, visiblePartOf } from "./source-runs"

// 見つかった所（文字の中の位置と長さ。target はプラグインが決める行き先で、押したときに返る）
export interface WordMatch {
  at: number
  length: number
  target: string
}

export type WordFinder = (text: string) => readonly WordMatch[]

// 原文の中での、リンクにする所（at と length は原文の中）
export type WordLink = WordMatch

// 文書の普通の文字から、リンクにする所を原文の位置で集める（原文の順）
export function wordLinksOf(document: MarkdownDocument, find: WordFinder): WordLink[] {
  const found: WordLink[] = []
  const inlines = (list: readonly MarkdownInline[]) => {
    for (const i of list) {
      if (i.kind === "text") {
        for (const m of find(i.value)) {
          const range = sourceRangeOf(i.runs, m.at, m.at + m.length)
          if (range !== NO_PART) found.push({ at: range.start, length: range.end - range.start, target: m.target })
        }
      } else if (i.kind === "strong" || i.kind === "emphasis" || i.kind === "delete") inlines(i.children)
    }
  }
  const blocks = (list: readonly MarkdownBlock[]) => {
    for (const b of list) {
      switch (b.kind) {
        case "paragraph":
        case "heading":
          inlines(b.children)
          break
        case "blockquote":
          blocks(b.children)
          break
        case "list":
          for (const item of b.items) blocks(item.children)
          break
        case "table":
          for (const c of [...b.head, ...b.body.flat()]) inlines(c.children)
          break
        default:
          break
      }
    }
  }
  blocks(document.blocks)
  for (const f of document.footnotes) blocks(f.children)
  return found.sort((a, b) => a.at - b.at)
}

// 文字を、リンクにする所で割った片（text はただの字、link はリンク。at は文字の中の位置）
export type WordPiece =
  | { kind: "text"; text: string; at: number }
  | { kind: "link"; text: string; at: number; target: string }

// 文字 text（links の at は、text の頭を 0 とした位置。重ならず、text の中に収まる物だけ）を片に割る。リンクの無い文字は 1 片で返す
export function splitWords(text: string, links: readonly WordMatch[]): WordPiece[] {
  const pieces: WordPiece[] = []
  let from = 0
  for (const l of links) {
    if (l.at < from || l.at + l.length > text.length || l.length <= 0) continue
    if (l.at > from) pieces.push({ kind: "text", text: text.slice(from, l.at), at: from })
    pieces.push({ kind: "link", text: text.slice(l.at, l.at + l.length), at: l.at, target: l.target })
    from = l.at + l.length
  }
  if (from < text.length || pieces.length === 0) pieces.push({ kind: "text", text: text.slice(from), at: from })
  return pieces
}

// 描く字の切れ端（見える字の一部。at は原文の中の頭、end は置き換えのときの原文の中の終わり）
export interface RunPart {
  text: string
  at: number
  end?: number
}

// 文中の字を、リンクにする所で割った片。片の字は、見える字と原文の対応ごとの切れ端 parts に割る
export type LinkedPiece = { kind: "text"; parts: RunPart[] } | { kind: "link"; target: string; parts: RunPart[] }

// 見える字 value（原文との対応 runs）を、リンクにする所 links（原文の位置。wordLinksOf で引いた物のうち、この字の中の物）で割る。
// 置き換えは切らない（links の頭と終わりは置き換えの境にある）
export function linkedPiecesOf(value: string, runs: readonly MarkdownRun[], links: readonly WordLink[]): LinkedPiece[] {
  const visible = links.flatMap(l => {
    const parts = runs.map(r => visiblePartOf(r, l.at, l.at + l.length)).filter(p => p !== NO_PART)
    if (parts.length === 0) return []
    const from = Math.min(...parts.map(p => p.from))
    return [{ at: from, length: Math.max(...parts.map(p => p.to)) - from, target: l.target }]
  })
  const partsIn = (from: number, to: number): RunPart[] =>
    runs.flatMap(r => {
      const [head, tail] = [Math.max(from, r.at), Math.min(to, r.at + r.length)]
      if (head >= tail) return []
      const text = value.slice(head, tail)
      return isSameRun(r)
        ? [{ text, at: r.range.start + head - r.at }]
        : [{ text, at: r.range.start, end: r.range.end }]
    })
  return splitWords(value, visible).map(p =>
    p.kind === "text"
      ? { kind: "text", parts: partsIn(p.at, p.at + p.text.length) }
      : { kind: "link", target: p.target, parts: partsIn(p.at, p.at + p.text.length) },
  )
}
