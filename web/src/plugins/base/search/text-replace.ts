// アクション text-replace: ページの文字の当たりを置き換える。探し方と替え方はページのタイプのプレゼンテーションの search（search.ts の SearchableDef）が決め、
// 替えるのは、search が返す持ち主のアクション（形なら item-update など）を、アクションデリゲートでこのページに行って替える
import { z } from "zod"
import type { Page } from "../../../core/schema/book"
import { kit } from "../kit"
import { delegatedDeclined } from "../utils/refusal"
import { findAll, type SearchQuery } from "./find"
import { type PieceHit, replaceChanges, searchableOf } from "./search"

const ARGS = z.strictObject({
  find: z.string().min(1), // 探す字（正規表現なら式）
  caseSensitive: z.boolean().optional(), // 大文字小文字を区別する（無ければ区別しない）
  regex: z.boolean().optional(), // 正規表現として読む（無ければ字のまま）
  replacement: z.string(), // 置き換える字（正規表現なら $1 などを使える）
  // 置き換える当たり 1 つ（検索ダイアログの今の当たり: 検索単位 piece の [start, end)）。無ければ、ページの当たりの全部
  hit: z.strictObject({ piece: z.string(), start: z.number().int().min(0), end: z.number().int().min(0) }).optional(),
})

export const TEXT_REPLACE = kit.defineAction({
  id: "text-replace",
  attach: { pages: true },
  aiDescription:
    "Replace the text find with replacement everywhere it is in a page's text, as the screen's search does (caseSensitive and regex default to false; with regex, ^ and $ match at each line and replacement can use $1). " +
    "It searches the text as drawn: a Markdown page's source, and on other pages the texts of the shapes, rows, nodes and lines without their **bold**, ==marker== and {color:…} marks and the bullets (- ) and numbers (1. ) that start the lines of a body; a hit that crosses those marks, a data table's cell, and pages that cannot be searched or replaced are left as they are. " +
    "Leave hit out (it is the screen's current hit). Returns replaced, the number of hits replaced (0 when none).",
  title: "Replace text",
  target: "page",
  args: ARGS,
  permissionScope: "page",
  run: (page, args, ctx) => {
    const query: SearchQuery = {
      text: args.find,
      caseSensitive: args.caseSensitive ?? false,
      regex: args.regex ?? false,
    }
    if (findAll("", query).kind === "bad-pattern")
      return { declined: "find is not a regular expression that can be read" }
    if (searchableOf(ctx.catalog, page) === "none") return { next: page, result: { replaced: 0 } }
    const only: PieceHit | undefined = args.hit
    const changes = replaceChanges(ctx.catalog, page as Page, query, args.replacement, only)
    if (only && changes.length === 0) return { declined: "that hit cannot be replaced" }
    let next = page
    for (const change of changes) {
      const done = ctx.delegate.perform({ held: next }, change.action, change.args)
      if (!done.ok) return delegatedDeclined(done, change.action)
      next = done.next
    }
    return { next, result: { replaced: changes.reduce((n, c) => n + c.count, 0) } }
  },
})
