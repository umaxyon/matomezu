// レコードを読む計算: ホストから引く読み口・変えたレコードに添える索引キーと横断検索の文字・AI に見せる一覧の行・種類の宣言。
// 台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { aiListsOf, listAIRecords, recordContext, UNLISTED_MODES } from "../core/ai-list"
import { type Annotations, restoreAllAnnotations, restoreAnnotations } from "../core/annotation"
import { NO_PAGE } from "../core/book"
import type { BookAnnotationsOf } from "../core/book-annotation"
import { readablePage } from "../core/book-read"
import { briefLine } from "../core/brief"
import type { CoreCatalog } from "../core/core-catalog"
import { type SubjectDef, shownToAI } from "../core/def/subject"
import { aiBackyardBooksOf } from "../core/entries"
import { rowsLibraryOf } from "../core/folders-tree"
import { contentsRead, libraryReadOf } from "../core/library-read"
import { boundEntryKeyOf } from "../core/mediator"
import { readsOnlyNames, type World } from "../core/perform-world"
import {
  type RecordAnnotationsChange,
  type RecordAnnotationsOf,
  restoreRecordAnnotationsChanges,
} from "../core/record-annotation"
import { type Condition, type KeyValues, keyValuesOf } from "../core/record-keys"
import { type RecordSource, sourceOf } from "../core/record-source"
import { REMOVED, type RecordChange, restoreRecords } from "../core/records"
import type { Page } from "../core/schema/page"
import { NO_PAGE_LOOK, type PageLook } from "../core/used-pages"
import type { Assembled } from "../store/plugin"
import { parseOr } from "./wire"

// ホストが置いた、レコードを引く口（常駐が行う間だけ答える。無ければ、受けたレコードだけで行う）: 1 件（無ければ空の文字）と、種類の全部（id → レコードの JSON）
// 探す口は、条件 where（JSON）に合うかもしれないレコードを id → { record, keys } で答える（keysOnly なら record は無い。keys は置き場所が持っている索引キーの値）
const hostRecords = globalThis as {
  matomezuHostRecord?: (subject: string, id: string) => string
  matomezuHostFind?: (subject: string, where: string, keysOnly: boolean) => string
}

// ホストが置いた、書庫のページ 1 枚を引く口（常駐が行う間と AI に見せる間だけ答える。ページの JSON。無ければ空の文字）
const hostPageOf = globalThis as { matomezuHostPage?: (id: string) => string }

// 書庫のページの読み口（形が描くのに使うほかのページを引く。ホストが口を置いていない・無い・読めないページは NO_PAGE）
export function hostPageLook(catalog: CoreCatalog): PageLook {
  const page = hostPageOf.matomezuHostPage
  if (!page) return NO_PAGE_LOOK
  return id => {
    const body = page(id)
    if (body === "") return NO_PAGE
    return (readablePage(catalog, parseOr(body) as object, true) as Page | undefined) ?? NO_PAGE
  }
}

// ホストが置いた、全部のページのアノテーションを引く口（常駐が行う間だけ答える。ページの id → 並びの JSON）
const hostAnnotationsOf = globalThis as { matomezuHostAnnotations?: () => string }

// 全部のページのアノテーションの読み口（ホストが口を置いていなければ null。形の合わない並びは、restoreAllAnnotations が外す）
export function hostAnnotations(): (() => Annotations) | null {
  const all = hostAnnotationsOf.matomezuHostAnnotations
  return all ? () => restoreAllAnnotations(parseOr(all())) : null
}

// ホストが置いた、ページが書庫のどこかに在るかを引く口（常駐が行う間だけ答える。行っていない間は在ると答える）
const hostHasPageOf = globalThis as { matomezuHostHasPage?: (id: string) => boolean }

// ページが書庫に在るかの読み口（ホストが口を置いていなければ null）
export function hostHasPage(): ((id: string) => boolean) | null {
  const one = hostHasPageOf.matomezuHostHasPage
  return one ? id => one(id) : null
}

// ホストが置いた、アセットがこのホストに在るかを引く口（常駐が行う間だけ答える。行っていない間は在ると答える）
const hostAssetOf = globalThis as { matomezuHostAsset?: (id: string) => boolean }

// アセットが在るかの読み口（ホストが口を置いていなければ null）
export function hostHasAsset(): ((id: string) => boolean) | null {
  const one = hostAssetOf.matomezuHostAsset
  return one ? id => one(id) : null
}

// ホストが置いた、運搬ファイルがこのホストに在るかと、その中身（無ければ空の文字）を引く口（常駐が行う間だけ答える）
const hostCarryFileOf = globalThis as {
  matomezuHostHasCarryFile?: (id: string) => boolean
  matomezuHostCarryFile?: (id: string) => string
}

// 運搬ファイルの読み口（ホストが口を置いていなければ null）
export function hostCarryFiles(): Pick<World, "hasCarryFile" | "carryFile"> | null {
  const { matomezuHostHasCarryFile: has, matomezuHostCarryFile: read } = hostCarryFileOf
  return has && read ? { hasCarryFile: id => has(id), carryFile: id => read(id) || undefined } : null
}

// ホストが置いた、レコード 1 件のアノテーションを引く口（常駐が行う間だけ答える。並びの JSON。無ければ空の文字）
const hostRecordAnnotationsOf = globalThis as {
  matomezuHostRecordAnnotations?: (subject: string, id: string) => string
}

// ホストが置いた、アノテーションの有るレコードの全部を引く口（常駐が行う間だけ答える。{subject, id, annotations} の並びの JSON）
const hostAllRecordAnnotationsOf = globalThis as { matomezuHostAllRecordAnnotations?: () => string }

// アノテーションの有るレコードの全部の読み口（ホストが口を置いていなければ null。形の合わない物は restoreAnnotations が外す）
export function hostAllRecordAnnotations(): (() => RecordAnnotationsChange[]) | null {
  const all = hostAllRecordAnnotationsOf.matomezuHostAllRecordAnnotations
  if (!all) return null
  return () => restoreRecordAnnotationsChanges(parseOr(all()))
}

// ホストが置いた、ブック（ブックの外のバインダも）1 つのアノテーションを引く口（常駐が行う間だけ答える。並びの JSON。無ければ空の文字）
const hostBookAnnotationsOf = globalThis as { matomezuHostBookAnnotations?: (book: string) => string }

// ホストが置いた、アノテーションの有るブック（ブックの外のバインダも）の全部を引く口（常駐が行う間だけ答える。id → 並びの JSON）
const hostAllBookAnnotationsOf = globalThis as { matomezuHostAllBookAnnotations?: () => string }

// ブックのアノテーションの読み口（ホストが口を置いていなければ null。形の合わない物は restoreAnnotations が外す）
export function hostBookAnnotations(): BookAnnotationsOf | null {
  const one = hostBookAnnotationsOf.matomezuHostBookAnnotations
  return one ? book => restoreAnnotations(parseOr(one(book))) : null
}

// アノテーションの有るブックの全部の読み口（ホストが口を置いていなければ null。形の合わない並びは、restoreAllAnnotations が外す）
export function hostAllBookAnnotations(): (() => Annotations) | null {
  const all = hostAllBookAnnotationsOf.matomezuHostAllBookAnnotations
  return all ? () => restoreAllAnnotations(parseOr(all())) : null
}

// レコードのアノテーションの読み口（ホストが口を置いていなければ null。形の合わない物は restoreAnnotations が外す）
export function hostRecordAnnotations(): RecordAnnotationsOf | null {
  const one = hostRecordAnnotationsOf.matomezuHostRecordAnnotations
  return one ? (subject, id) => restoreAnnotations(parseOr(one(subject, id))) : null
}

type HostFound = Readonly<Record<string, { record?: unknown; keys?: KeyValues }>>

// レコードの読み口: 受けたレコード given（宛先と、種類の並びで読む種類）に無い物は、ホストから引く
export function hostSource(given: Readonly<Record<string, Readonly<Record<string, unknown>>>>): RecordSource | null {
  const { matomezuHostRecord: one, matomezuHostFind: find } = hostRecords
  if (!one || !find) return null
  const found = (subject: string, where: readonly Condition[], keysOnly: boolean): HostFound =>
    (parseOr(find(subject, JSON.stringify(where), keysOnly)) ?? {}) as HostFound
  return {
    byId: (subject, id) => given[subject]?.[id] ?? parseOr(one(subject, id)),
    candidates: (subject, where) => ({
      ...Object.fromEntries(Object.entries(found(subject, where, false)).map(([id, row]) => [id, row.record])),
      ...given[subject],
    }),
    keys: (subject, where) =>
      Object.fromEntries(Object.entries(found(subject, where, true)).map(([id, row]) => [id, row.keys ?? {}])),
  }
}

// ホストの読み口（hostSource。受けたレコードは無い）。ホストが口を置いていなければ、レコードが 1 件も無い読み口
export const hostSourceOrEmpty = (): RecordSource => hostSource({}) ?? sourceOf({})

// 変えたレコード 1 件に、索引キーの値を添える（置き場所が中身とは別に置く。消したレコードと、索引キーの無い種類には添えない）
export function withKeys(
  catalog: CoreCatalog,
  change: RecordChange,
): RecordChange & { keys?: KeyValues; search?: { title: string; body: string } } {
  const def = catalog.subjects.get(change.subject)
  if (def === undefined || change.record === REMOVED) return change
  const search = def.searchTexts ? searchTextOf(def, change.record) : undefined
  return {
    ...change,
    ...(def.keys ? { keys: keyValuesOf(def, change.record) } : {}),
    ...(search ? { search } : {}),
  }
}

// レコード 1 件の、横断検索に使う文字（形に合わない・関数が投げたレコードは undefined）
function searchTextOf(def: SubjectDef, record: unknown): { title: string; body: string } | undefined {
  const texts = def.searchTexts
  if (texts === undefined) return undefined
  return onRecord(def, record, data => {
    const { title, body } = texts(data)
    return { title: title ?? "", body: body ?? "" }
  })
}

// レコード 1 件を種類 def の形で確かめ、プラグインの関数 f に渡した答え。形に合わないか f が投げたら undefined（1 件の誤りで、ほかのレコードを止めない）
function onRecord<T>(def: SubjectDef, record: unknown, f: (data: never) => T): T | undefined {
  const parsed = def.record.safeParse(record)
  if (!parsed.success) return undefined
  try {
    return f(parsed.data as never)
  } catch {
    return undefined
  }
}

// engine.ts の matomezuAiRecords の中身
export function aiRecordsOf(of: Assembled, kind: string, records: string, where: string, unlisted: string): string {
  const def = of.catalog.core.subjects.get(kind)
  if (def === undefined || def.aiBrief === undefined) return "null"
  const source = hostSource({})
  const mode = UNLISTED_MODES.find(m => m === unlisted) ?? "hide"
  return JSON.stringify(
    listAIRecords(
      of.catalog.core,
      def,
      JSON.parse(records) as unknown[],
      JSON.parse(where) as Record<string, string>,
      mode,
      (subject, id) => source?.byId(subject, id),
    ),
  )
}

// engine.ts の matomezuRecordBooks の中身: 種類 kind のレコード ids（JSON の並び）のうち、AI に見せるバックヤードのブックが在る物の id → そのブックの並び（core/entries.ts の aiBackyardBooksOf）。
// folders は書庫のフォルダの行の全部（JSON の並び）
export function recordBooksOf(of: Assembled, kind: string, ids: string, folders: string): string {
  const library = rowsLibraryOf((parseOr(folders) as unknown[] | undefined) ?? [], {})
  const out: Record<string, ReturnType<typeof aiBackyardBooksOf>> = {}
  for (const id of (parseOr(ids) as string[] | undefined) ?? []) {
    const books = aiBackyardBooksOf(of.catalog.core, library, { subject: kind, id })
    if (books.length > 0) out[id] = books
  }
  return JSON.stringify(out)
}

// engine.ts の matomezuKinds の中身
export function kindsOf(of: Assembled): string {
  return JSON.stringify(
    [...of.catalog.core.subjects.values()].map(s => {
      const { list, unlistedList } = aiListsOf(s)
      return {
        subject: s.id,
        keys: Object.entries(s.keys ?? {}).map(([name, key]) => ({ name, type: key.type })),
        // 対象の定義の版（この版で書いたレコードだけを置き場所が読む口に出す）
        version: s.version ?? 1,
        // AI に見せる種類か（aiBrief を書いた種類）
        search: s.searchTexts !== undefined,
        ai: shownToAI(s),
        // ビジターの窓に見せる種類か（shownToVisitors を書いた種類）
        visitor: s.shownToVisitors === true,
        // 書庫のエントリに結び付く種類の、そのエントリの id を値に持つ索引キー（結び付かない種類には無い。常駐が、ビジターの窓に見せないエントリに結び付くレコードを、ビジターの窓に渡さない）
        entryKey: boundEntryKeyOf(of.catalog.core, s.id),
        // 後読みフィールドの宣言（heldLater を書いた種類。常駐が、窓が中身を持たないレコードから抜く）
        ...(s.heldLater ? { heldLater: s.heldLater } : {}),
        // ページの写しを持つ種類か（pageCopies を書いた種類。常駐が種類を伝えたあとに、写しの版を合わせる）
        ...(s.pageCopies ? { pageCopies: true } : {}),
        // 目次に載せない物がある種類の、載せない物の説明と、載せない物を分ける索引キー（aiListed。read_records の unlisted を受ける種類）
        ...(shownToAI(s) && s.aiListed
          ? { aiUnlisted: s.aiListed.unlisted, aiUnlistedKey: s.aiListed.unlistedKey }
          : {}),
        // 索引キーで探す種類の、一覧の既定の並びと件数と、載せない物だけの一覧の並びと件数
        ...(list ? { aiList: list } : {}),
        ...(unlistedList ? { aiUnlistedList: unlistedList } : {}),
      }
    }),
  )
}

// engine.ts の matomezuAiRows の中身
export function aiRowsOf(of: Assembled, kind: string, records: string): string {
  const catalog = of.catalog.core
  const source = hostSource({})
  const def = catalog.subjects.get(kind)
  const brief = def?.aiBrief
  if (def === undefined || brief === undefined) return "null"
  return JSON.stringify(
    (JSON.parse(records) as unknown[]).map(
      r =>
        onRecord(def, r, (data: { id: string }) => {
          const line = briefLine(
            brief(
              data,
              recordContext(catalog, def, data, (s, i) => source?.byId(s, i)),
            ),
            120,
          )
          return { id: data.id, ...(def.aiRow?.(data) ?? {}), ...(line === "" ? {} : { brief: line }) }
        }) ?? { id: String((r as { id?: unknown } | null)?.id ?? "") },
    ),
  )
}

// engine.ts の matomezuAiFulls の中身: 種類 kind のレコード records（JSON の並び）の、AI に返す全文（aiFull）の並び（受けた順のまま）。
// 種類が aiFull を書いていなければ null（常駐はレコードそのままを返す）。形に合わない・aiFull が投げたレコードは、そのまま
export function aiFullsOf(of: Assembled, kind: string, records: string): string {
  const catalog = of.catalog.core
  const source = hostSource({})
  const def = catalog.subjects.get(kind)
  const full = def?.aiFull
  if (def === undefined || full === undefined) return "null"
  return JSON.stringify(
    (JSON.parse(records) as unknown[]).map(
      r =>
        onRecord(def, r, (data: { id: string }) =>
          full(
            data,
            recordContext(catalog, def, data, (s, i) => source?.byId(s, i)),
          ),
        ) ?? r,
    ),
  )
}

// engine.ts の matomezuKeysOf の中身
export function keysOf(of: Assembled, subject: string, records: string): string {
  const def = of.catalog.core.subjects.get(subject)
  const table = restoreRecords({ [subject]: parseOr(records) })[subject] ?? {}
  return JSON.stringify(
    Object.fromEntries(Object.entries(table).map(([id, record]) => [id, def ? keyValuesOf(def, record) : {}])),
  )
}

// engine.ts の matomezuSearchTextsOf の中身
export function searchTextsOf(of: Assembled, subject: string, records: string): string {
  const def = of.catalog.core.subjects.get(subject)
  const out: Record<string, { title: string; body: string }> = {}
  if (def?.searchTexts) {
    for (const [id, record] of Object.entries(parseOr(records) as Record<string, unknown>)) {
      const text = searchTextOf(def, record)
      if (text) out[id] = text
    }
  }
  return JSON.stringify(out)
}

// engine.ts の matomezuParentsOf の中身
export function parentsOf(of: Assembled, subject: string, records: string): string {
  const def = of.catalog.core.subjects.get(subject)
  const out: Record<string, { subject: string; id: string }> = {}
  if (def?.refers) {
    for (const [id, record] of Object.entries(parseOr(records) as Record<string, unknown>)) {
      const refers = def.refers
      const first = onRecord(def, record, data => refers(data)[0])
      if (first) out[id] = { subject: first.subject, id: first.id }
    }
  }
  return JSON.stringify(out)
}

// engine.ts の matomezuSubjectRoles の中身
export function subjectRolesOf(of: Assembled): string {
  return JSON.stringify(
    Object.fromEntries([...of.catalog.core.subjects.values()].flatMap(s => (s.role ? [[s.role, s.id]] : []))),
  )
}

// engine.ts の matomezuActionNeeds の中身: 対象の種類（レコードが対象でなければ null）・中身を読む物・ページメタだけを読むか・番号の表を渡す種類
export function actionNeedsOf(of: Assembled, action: string, args: string): string {
  const def = of.catalog.core.actions.get(action)
  const subject = def && of.catalog.core.subjects.has(def.target) ? def.target : null
  const read = subject === null ? undefined : libraryReadOf(of.catalog.core, action, parseOr(args))
  // 番号の表を渡す種類: 対象の種類と writes の種類のうち、番号を振る物（書庫が対象のアクションは writes の種類だけ）
  const counted = [...(subject === null ? [] : [subject]), ...(def?.writes ?? [])].filter(
    s => of.catalog.core.subjects.get(s)?.numbered,
  )
  return JSON.stringify({
    subject,
    entries: read === undefined ? [] : contentsRead(read),
    names: read === "meta" || (read !== undefined && "withContents" in read) || readsOnlyNames(def?.target),
    counted,
  })
}
