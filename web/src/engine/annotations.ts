// アノテーションの計算: 残したアノテーションの確かめ・AI に見せる並びと 1 行・プラグインを外したときと期限で除く物。
// 台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import {
  type Annotation,
  annotationBriefs,
  annotationsForAi,
  checkAnnotations,
  restoreAnnotations,
  SHOWN_KINDS,
  unexpired,
} from "../core/annotation"
import { lineupWithoutHiddenOf, pagesOf } from "../core/book"
import { bookAnnotationsForAi } from "../core/book-annotation"
import { readablePage, restoreBooks } from "../core/book-read"
import type { CoreCatalog } from "../core/core-catalog"
import { translate } from "../core/i18n/i18n"
import { workroomRemovals } from "../core/mediator"
import { splitId } from "../core/names"
import type { ItemPage } from "../core/placed"
import { recordAnnotationsForAi } from "../core/record-annotation"
import { restoreSettings } from "../core/settings"
import { type WarningLine, warningLine } from "../core/warnings"
import { examplesOf } from "../plugins/base"
import type { Assembled } from "../store/plugin"

// ステージエントリ（ブックか、ブックの外のページ・バインダ）と、そのページごとのアノテーション（ページの id → 並び）の組（常駐が渡す）
type Annotated = { annotations: Readonly<Record<string, unknown>> } & (
  | { kind: "book"; book: unknown }
  | { kind: "page"; page: unknown }
  | { kind: "binder"; pages: readonly unknown[] }
)

// 組 p のステージエントリのページ（ブックなら並びの全部、ブックの外のページならその 1 枚、ブックの外のバインダなら中のページのうち読める物。
// どれも見せる並び lineupWithoutHiddenOf の物で、隠しページは入らない）。読めなければ null
function pagesOfAnnotated(catalog: CoreCatalog, p: Annotated): readonly ItemPage[] | null {
  if (p.kind === "book") {
    const [book] = restoreBooks(catalog, [p.book])
    return book ? pagesOf(lineupWithoutHiddenOf(book)) : null
  }
  const read = (page: unknown) =>
    typeof page === "object" && page !== null ? readablePage(catalog, page, p.kind === "page") : undefined
  const pages = (p.kind === "binder" ? p.pages : [p.page]).map(read).filter(page => page !== undefined)
  return pages.length > 0 ? lineupWithoutHiddenOf({ lineup: pages as ItemPage[] }).lineup : null
}

// engine.ts の matomezuCheckAnnotations の中身
// 答えは、warning の有るページの id → その 1 行ずつ
export function checkAnnotationLines(of: Assembled, pairs: string): string {
  const catalog = of.catalog.core
  const lines: Record<string, WarningLine[]> = {}
  for (const p of JSON.parse(pairs) as Annotated[])
    for (const page of pagesOfAnnotated(catalog, p) ?? []) {
      const found = checkAnnotations(catalog, page, restoreAnnotations(p.annotations[page.id])).map(warningLine)
      if (found.length > 0) lines[page.id] = found
    }
  return JSON.stringify(lines)
}

// engine.ts の matomezuAiAnnotations の中身
export function aiAnnotationsOf(of: Assembled, pairs: string): string {
  const catalog = of.catalog.core
  const out = (JSON.parse(pairs) as Annotated[]).map(p => {
    const pages = pagesOfAnnotated(catalog, p)
    return pages
      ? pages.flatMap(page => annotationsForAi(catalog, page, restoreAnnotations(p.annotations[page.id])))
      : Object.entries(p.annotations).flatMap(([page, list]) =>
          restoreAnnotations(list).map(a => ({ ...a, page, awaits: false })),
        )
  })
  return JSON.stringify(out)
}

// engine.ts の matomezuAiBriefs の中身
export function aiBriefsOf(of: Assembled, pairs: string): string {
  const catalog = of.catalog.core
  const out = (JSON.parse(pairs) as Annotated[]).map(p =>
    Object.fromEntries(
      (pagesOfAnnotated(catalog, p) ?? []).map(page => [
        page.id,
        annotationBriefs(catalog, page, restoreAnnotations(p.annotations[page.id])),
      ]),
    ),
  )
  return JSON.stringify(out)
}

// engine.ts の matomezuAnnotationsWithout の中身
export function annotationsWithout(plugin: string, list: string): string {
  const all = restoreAnnotations(JSON.parse(list))
  const kept = all.filter(a => splitId(String(a.annotation)).owner !== plugin)
  return JSON.stringify({ annotations: kept, changed: kept.length !== all.length })
}

// engine.ts の matomezuSentToRooms の中身
export function sentToRooms(of: Assembled, list: string, rooms: string): string {
  const all = restoreAnnotations(JSON.parse(list))
  const there = new Set(JSON.parse(rooms) as string[])
  const kept = workroomRemovals(of.catalog.core, { all }, room => !there.has(room)).all
  return JSON.stringify({ annotations: kept ?? all, changed: kept !== undefined })
}

// engine.ts の matomezuUnexpired の中身
export function unexpiredOf(
  of: Assembled,
  list: string,
  settings: string,
  now: string,
  kept: string,
  resting: string,
): string {
  const all = restoreAnnotations(JSON.parse(list))
  const live = unexpired(
    of.catalog.core,
    all,
    restoreSettings(JSON.parse(settings)),
    now,
    new Set(JSON.parse(kept) as string[]),
    new Set(JSON.parse(resting) as string[]),
  )
  return JSON.stringify({ annotations: live, changed: live !== all })
}

// engine.ts の matomezuAiBookAnnotations の中身: ブック・ブックの外のバインダの id とそのアノテーションの組ごとに、AI に見せる並びと 1 行（bookAnnotationsForAi）
export function aiBookAnnotationsOf(of: Assembled, items: string): string {
  const catalog = of.catalog.core
  const out = (JSON.parse(items) as { id: string; annotations: unknown }[]).map(i =>
    bookAnnotationsForAi(catalog, i.id, restoreAnnotations(i.annotations)),
  )
  return JSON.stringify(out)
}

// engine.ts の matomezuAiRecordAnnotations の中身: レコードとそのアノテーションの組ごとに、AI に見せる並びと 1 行（recordAnnotationsForAi）。
// 鳥レンジ表示対象がページのタイプか作例なら、名前（英語）を添える（ホストの機能台帳にしか名前の無い物。書庫の物とレコードの名前は、常駐が添える）
export function aiRecordAnnotationsOf(of: Assembled, items: string): string {
  const catalog = of.catalog.core
  const out = (JSON.parse(items) as { subject: string; id: string; record: unknown; annotations: unknown }[]).map(i => {
    const held = recordAnnotationsForAi(
      catalog,
      { subject: i.subject, id: i.id },
      i.record,
      restoreAnnotations(i.annotations),
    )
    return { ...held, annotations: held.annotations.map(a => definedNamed(catalog, a as Annotation)) }
  })
  return JSON.stringify(out)
}

// アノテーション a の鳥レンジ表示対象のうち、機能台帳の定義の物（ページのタイプ・作例）に名前を添えた物（引けない id は id だけのまま）
function definedNamed(catalog: CoreCatalog, a: Annotation): unknown {
  const nameOf = (kind: string, id: string) => {
    const title =
      kind === SHOWN_KINDS.pageType
        ? catalog.pageTypes.get(id)?.title
        : kind === SHOWN_KINDS.example
          ? examplesOf(catalog).find(e => e.def.id === id)?.def.title
          : undefined
    return title === undefined ? undefined : translate(catalog.messages, "en", title)
  }
  return {
    ...a,
    anchors: a.anchors.map(at => {
      if (typeof at !== "object" || !("content" in at) || typeof at.content !== "object") return at
      const name = nameOf(at.content.kind, at.content.id)
      return name === undefined ? at : { ...at, content: { ...at.content, name } }
    }),
  }
}
