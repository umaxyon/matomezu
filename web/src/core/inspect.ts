// 問い合わせ: ある値や許可が、どの決まりからどの順で決まったかを返す（デバッグと AI の問い合わせに使う）。
// 口はこの inspect 1 つで、問い合わせの種類（kind）ごとに調べ方を足す。
// ステップ（steps）は見る順に並べ、最初に値のあったステップで決まる（決まった後のステップも並べる）。ステップの出どころは文ではなくデータで返す

import { type Actor, canAct, isUser, isVisitor } from "./actor"
import { allPagesOf, findBinder, findPage, foundPage, NO_BINDER, NO_PAGE } from "./book"
import { bookAnnotationAllowed } from "./book-annotation"
import type { ActionId, SubjectId } from "./catalog"
import { type CoreCatalog, pageType } from "./core-catalog"
import {
  type ActionContext,
  type ActionDef,
  ANY_PAGE_TYPE,
  attachedTo,
  BASE_TARGETS,
  changesBookOnly,
  isInOutermost,
  isOnPage,
  NO_CONTROL_CENTER,
} from "./def/action"
import type { ControlCenterDef } from "./def/control-center"
import type { PageTypeDef } from "./def/page-type"
import type { PageWhere, PermissionQuery, PlaceEntry, PlaceFolder, ReferredRecord } from "./def/permission"
import type { Where } from "./def/permission-scope"
import type { SubjectDef } from "./def/subject"
import { type Folder, type PageMeta, pageMetaOf } from "./folders"
import { bookMetaFrom } from "./folders-books"
import { foldersOverIn } from "./folders-tree"
import { idsIn } from "./ids"
import type { KeyBinding } from "./keys"
import { permissionSteps } from "./mediator"
import { backyardEntryIn, type WithFolders } from "./permission-input"
import { recordAnnotationAllowed } from "./record-annotation"
import type { WithSource } from "./record-source"
import type { BinderMeta, BookMeta } from "./schema/book"

// ステップの出どころ
export type Source =
  | { source: "catalog"; table: "actions" | "pageTypes"; id: string } // 表にその定義があるか
  | { source: "pageType"; id: string; field: "actions.without" | "actions.add" } // ページのタイプが外す・足すアクション
  | { source: "subject"; id: string; field: "annotations" } // レコードの種類の対象の定義が、アクションの付く先のアノテーションを受けるか
  | { source: "action"; id: string; field: "attach"; pageType: string } // アクションの付く先が、そのタイプのページに当てはまるか
  | { source: "action"; id: string; field: "attach.books" | "attach.pages" } // アクションが、どのブック・どのページにも付くか（ページを名指さないとき）
  | { source: "action"; id: string; field: "attach.annotations" } // アクションの付く先の種類が、どれもブックに付けられるか（種類の定義の onBooks。ブックのアノテーションのとき）
  | { source: "action"; id: string; field: "run" } // 名指した所がブックに無い: ここでは止めず、行う側（run）が断る
  | { source: "action"; id: string; field: "userOnly" } // 利用者だけが行うアクションを、AI が頼んだ
  | { source: "action"; id: string; field: "visitorLocal" } // ビジターが、その窓の中だけで行えるアクションのほかを頼んだ
  | { source: "participation"; id: string; because: "not-joined" } // 参加が確定していない AI が、参加を頼む役のほかのアクションを頼んだ
  | { source: "userSetting"; id: string; field: "userOnly" } // 利用者だけが変える利用者の設定の項目を、AI が変えようとした
  | { source: "controlCenter"; id: string; field: "actions" } // コントロールセンターが許すアクション
  | { source: "controlCenter"; id: string; field: "fixedUserSettings"; setting: string } // コントロールセンターが変えさせない利用者の設定の項目
  | { source: "controlCenter"; id: null } // コントロールセンターが無い（一覧と設定のアクションは使えない）
  | { source: "permission"; id: string } // 認可ステップが止めた（core/def/permission.ts）
  // キーバインドの行（誰の行か・書いたプラグイン・使わなかった理由。store/keys.ts の inspectKey）
  | {
      source: "key"
      from: "user" | "builtin" | "plugin"
      plugin: string | null
      binding: KeyBinding
      dropped?: "removed"
    }

export interface Step<V> {
  from: Source
  value: V | null // そのステップに値が無ければ null
}

export interface Inspected<V> {
  value: V | null // 決まった値（どのステップにも無ければ null）
  decidedBy: Source | null
  steps: Step<V>[]
}

export type Query =
  // アクションを使えるか。book はアクションが変えるブック（ブックが対象のアクションは、そのブック）、where はその中の所（分からなければ無い）、actor は誰が行うか。
  // 認可ステップは book か record があるときに見る。settings は、利用者の設定が対象のアクションで変える項目の id（項目ごとに見る）
  | {
      kind: "action"
      action: string
      book?: BookMeta
      settings?: readonly string[]
      where?: Where
      actor: Actor
      // レコードが対象のアクションの宛先のレコード（作るなら none）と、そのレコードが指すほかのレコード。認可ステップは record があるときに見る
      record?: { record: unknown; refs: readonly ReferredRecord[]; subject?: string } // subject はレコードの種類（無ければアクションの対象。レコードのアノテーションに行うアクションは、そのレコードの種類）
      // ブックの中でなく、ページそのもので問うときのページ（ブックの外のページか、ブックの外のバインダの中のページか、作るページ）。認可ステップには kind "page" で問い、
      // ブック・ページ・アノテーションが対象のアクションを使えるかは、そのページのタイプで決める
      page?: AskedPage
      // 書庫のフォルダに入れる・作る物で問うときの、入れる先と物。認可ステップには kind "place" で問う
      place?: AskedPlace
      // ブックのアノテーションに行うアクションか（book のブックか、page に問うブックの外のバインダのページの、それ自身のアノテーション）。
      // 使えるかは、ページのタイプでなく、アクションの付く先の種類がブックに付けられるかで決める
      annotated?: true
    }
  // ページのタイプ type のページで、アクション action を使えるか（タイプが外す・足す物とアクションの付く先だけで決まる。アクター・コントロールセンター・認可ステップは見ない）。
  // ブック自身だけを変えるアクション（許可スコープが "book"）は、タイプでは決まらないので、タイプに依らない付く先（attach の books）で決める。
  // AI や一覧に並べるのと、ブックの外に作る・写す物のタイプを確かめるのに使う
  | { kind: "type"; action: string; type: string }

// 置き場所で問うときの、入れる先の書庫のフォルダの列と、入れる・作る物（core/def/permission.ts の PlacePermissionQuery）
export interface AskedPlace {
  into: readonly PlaceFolder[]
  entry: PlaceEntry
}

// ページそのもので問うときの、ページと、認可ステップに見せるフォルダの列と、所（core/def/permission.ts の PagePermissionQuery）
export interface AskedPage {
  page: PageMeta
  folders: readonly Folder[]
  where?: PageWhere
}

// ctx は行う文脈（コントロールセンターと、在れば core が持たせたレコードの読み口と書庫のフォルダ。認可ステップの読み口とバックヤードに使う）
// id のバインダが入れるページのタイプ（バインダが無ければ undefined）
function typeOfBinder(book: BookMeta, id: string): string | undefined {
  const binder = findBinder(book, id)
  return binder === NO_BINDER ? undefined : binder.pageType
}

export function inspect(
  catalog: CoreCatalog,
  query: Query,
  ctx?: Pick<ActionContext, "controlCenter"> & WithSource & WithFolders,
): Inspected<boolean> {
  if (query.kind === "type") return typeAnswer(catalog, query)
  return action(catalog, query, ctx ?? { controlCenter: NO_CONTROL_CENTER })
}

// タイプだけで問う答え（Query の kind "type"）: 表にあるか → タイプが表にあるか → タイプで使えるか（ブック自身だけを変えるアクションは、タイプに依らない付く先）
function typeAnswer(catalog: CoreCatalog, q: Extract<Query, { kind: "type" }>): Inspected<boolean> {
  const def: ActionDef | undefined = catalog.actions.get(q.action)
  const type = catalog.pageTypes.get(q.type)
  const known: Step<boolean>[] = [
    { from: { source: "catalog", table: "actions", id: q.action }, value: def ? null : false },
    { from: { source: "catalog", table: "pageTypes", id: q.type }, value: type ? null : false },
  ]
  if (!def || !type) return decide(known)
  if (!changesBookOnly(def)) return decide([...known, ...typeSteps(def, type)])
  return decide([
    ...known,
    { from: { source: "action", id: def.id, field: "attach.books" }, value: def.attach?.books === true },
  ])
}

// アクション action を、開いているブック book の所 where で使えるかの問い。ブック・ページ・アノテーションが対象のアクションだけ book と where を渡す
// （ほかの対象は、コントロールセンターで決まる）
// 開いている物がブックの外のページ（AskedOutermost の page と folders）なら、ページ・アノテーションが対象のアクションを、そのページそのもので問う
// （所は、その中の物 ids だけ。ブックが対象のアクションは、ブックが無いので問わない）
export function actionQuery(
  catalog: CoreCatalog,
  action: string,
  on: AskedOutermost | undefined,
  actor: Actor,
  where?: Where,
): Query {
  const target = catalog.actions.get(action)?.target
  const base = { kind: "action" as const, action, actor }
  if (on === undefined || !isInOutermost(target)) return base
  if (target === "book" && !("book" in on)) return base
  return openedQuery(action, on, actor, where)
}

// ステージで開いている物（ステージエントリ）のうち、問う相手になる物: ブック（book）か、ブックの外のページ（そのページ page と、認可ステップに見せるフォルダの列 folders）
// ブックの外のバインダを開いているなら、開いているページと、そのバインダ（binder。中のページごと。ブックが対象のアクションは、core/perform-permit.ts の openedAnswer がバインダで問う）
export type AskedOutermost =
  | { book: BookMeta }
  | Pick<AskedPage, "page" | "folders">
  | (Pick<AskedPage, "page" | "folders"> & { binder: BinderMeta })

// アクション action を、開いている物 on の所 where を変える物として問う（アクションの対象は見ない。ブックの外のページの所は、その中の物 ids だけ）
export function openedQuery(action: string, on: AskedOutermost, actor: Actor, where?: Where): Query {
  const base = { kind: "action" as const, action, actor }
  if ("book" in on) return { ...base, book: on.book, ...(where ? { where } : {}) }
  const page: AskedPage = { page: on.page, folders: on.folders, ...(where?.ids ? { where: { ids: where.ids } } : {}) }
  return { ...base, page }
}

// ステップの並びの答え: 最初に決めたステップの値（どれも決めなければ null）
export const decide = <V>(steps: Step<V>[]): Inspected<V> => {
  const hit = steps.find(s => s.value !== null)
  return { value: hit?.value ?? null, decidedBy: hit?.from ?? null, steps }
}

// レコードのアノテーションに行うアクションを使えるかのステップ: レコードの種類の対象の定義がアノテーションを受け（annotations）、アクションの付く先の種類を外していない
function recordSteps(catalog: CoreCatalog, def: ActionDef, record: { subject?: string }): Step<boolean>[] {
  const subject = record.subject ?? def.target
  const attached = def.attach?.annotations ?? []
  return [
    {
      from: { source: "subject", id: subject, field: "annotations" },
      value: attached.length > 0 && attached.every(a => recordAnnotationAllowed(catalog, subject, a)),
    },
  ]
}

// ブックのアノテーションに行うアクションを使えるかのステップ: アクションの付く先の種類が、どれもブックに付けられる（種類の定義の onBooks）
function bookSteps(catalog: CoreCatalog, def: ActionDef): Step<boolean>[] {
  const attached = def.attach?.annotations ?? []
  return [
    {
      from: { source: "action", id: def.id, field: "attach.annotations" },
      value: attached.length > 0 && attached.every(a => bookAnnotationAllowed(catalog, a)),
    },
  ]
}

// タイプ type でアクションを使えるかのステップ: タイプが外す（without）→ タイプが足す（add）→ アクションの付く先（attach）
function typeSteps(def: ActionDef, type: PageTypeDef): Step<boolean>[] {
  return [
    {
      from: { source: "pageType", id: type.id, field: "actions.without" },
      value: type.actions.without?.includes(def.id as ActionId) ? false : null,
    },
    {
      from: { source: "pageType", id: type.id, field: "actions.add" },
      value: type.actions.add?.includes(def.id as ActionId) ? true : null,
    },
    { from: { source: "action", id: def.id, field: "attach", pageType: type.id }, value: attachedTo(def, type) },
  ]
}

// アクション def を、ブック book の所 where で使えるかのステップ。
// - 所がページのタイプを決める（ページ page・その中の物 ids・エントリ entries・作るページ creates）: そのタイプで決める（いくつものタイプにまたがるなら、どのタイプでも使えるときだけ）
// - 作るページのタイプがまだ分からない（ANY_PAGE_TYPE）: どれかのタイプで使えるか
// - アノテーションが対象で所が無い: ブックのどれかのページのタイプで使えるか（結び付く物のページごとの確かめは、行った後。core/annotation.ts）
// - ページが対象で、どのページも変える所（allPages）: ブックのどのページのタイプでも使えるか
// - ほか（ブック自身が対象・所がページを決めない）: タイプに依らない付く先（ブックが対象なら attach の books、ページが対象なら pages）だけで決める
function placeSteps(catalog: CoreCatalog, def: ActionDef, book: BookMeta, where: Where | undefined): Step<boolean>[] {
  const at = typesAt(catalog, def, book, where)
  if (at === "missing") return [{ from: { source: "action", id: def.id, field: "run" }, value: true }]
  const onPage = def.target === "page"
  const field = onPage ? "attach.pages" : "attach.books"
  if (at === null)
    return [
      {
        from: { source: "action", id: def.id, field },
        value: (onPage ? def.attach?.pages : def.attach?.books) === true,
      },
    ]
  const [first, ...rest] = at.types.map(t => typeSteps(def, t))
  if (!first) return [{ from: { source: "action", id: def.id, field }, value: false }]
  if (at.need === "some") return [first, ...rest].find(steps => decide(steps).value === true) ?? first
  return [first, ...rest].find(steps => decide(steps).value !== true) ?? first
}

// 所 where が決めるページのタイプ（重ねずに）と、どのタイプでも使えることが要るか（every）、どれかで使えればよいか（some）。
// 所がページのタイプを決めなければ null（ブック自身）。名指したページ・物・エントリ・作るタイプが無ければ "missing"（タイプでは決められない。無い物は run が断る）
function typesAt(
  catalog: CoreCatalog,
  def: ActionDef,
  book: BookMeta,
  where: Where | undefined,
): { types: PageTypeDef[]; need: "every" | "some" } | "missing" | null {
  // 許可スコープが "book" のアクションは、問う側が所を添えても、ページのタイプでは決めない（画面と perform で答えが割れないように）
  if (changesBookOnly(def)) return null
  const every = (ids: readonly (string | undefined)[]) =>
    (ids.length === 0 && def.target !== "annotations") || ids.includes(undefined)
      ? ("missing" as const)
      : { types: [...new Set(ids)].flatMap(t => (t ? [pageType(catalog, t)] : [])), need: "every" as const }
  if (where?.creates === ANY_PAGE_TYPE) return { types: [...catalog.pageTypes.values()], need: "some" }
  if (where?.creates !== undefined) return every([catalog.pageTypes.get(where.creates)?.id])
  if (where?.entries !== undefined)
    // 表に無い物は、タイプが分からないので使えない
    return every(
      where.entries
        .map(id => foundPage(findPage(book, id))?.type ?? typeOfBinder(book, id))
        .map(type => (type !== undefined && catalog.pageTypes.has(type) ? type : undefined)),
    )
  const pages = allPagesOf(book)
  if (where?.page !== undefined) return every(pages.filter(p => p.id === where.page).map(p => p.type))
  if (where?.ids !== undefined)
    return every(
      pages
        .filter(({ id: _page, ...content }) => {
          const ids = new Set(idsIn(content))
          return where.ids?.some(id => ids.has(id))
        })
        .map(p => p.type),
    )
  // ページが対象で、どのページも変える所（allPages）なら、ブックのどのページのタイプでも使えるときだけ（ページが 1 枚も無ければ、使えない）。
  // アノテーションが対象で所が無ければ、ブックのどれかのページのタイプ
  const types = [...new Set(pages.map(p => p.type))].map(t => pageType(catalog, t))
  if (def.target === "page" && where?.allPages) return { types, need: "every" }
  return def.target === "annotations" ? { types, need: "some" } : null
}

// 答え answer を決めたのが、所のステップ（ページのタイプとアクションの付く先）か
export const decidedByPlace = (answer: Inspected<boolean>): boolean =>
  answer.decidedBy?.source === "pageType" ||
  (answer.decidedBy?.source === "action" &&
    answer.decidedBy.field !== "userOnly" &&
    answer.decidedBy.field !== "visitorLocal")

// 認可ステップへの行う前の問い: ページ・アノテーションが対象で、宛先のページが分かっていれば、そのページと、入れているフォルダの列で問う。
// ほかは、ブックで問う
function permissionQuery(
  def: ActionDef,
  book: BookMeta,
  where: Where | undefined,
  actor: Actor,
  ctx: object,
): PermissionQuery {
  const meta = bookMetaFrom(book)
  const found = isOnPage(def.target) && where?.page !== undefined ? findPage(meta, where.page) : NO_PAGE
  const page = found === NO_PAGE ? undefined : found.page
  const entry = backyardEntryIn(ctx, book.id)
  const backyardEntry = entry ? { backyardEntry: entry } : {}
  if (!page) return { kind: "folder", action: def, folder: meta, actor, ...(where ? { where } : {}), ...backyardEntry }
  const ids = where?.ids
  return {
    kind: "page",
    action: def,
    page,
    folders: foldersOverIn(book, page.id),
    actor,
    ...(ids ? { where: { ids } } : {}),
    ...backyardEntry,
  }
}

// 参加者を作る役（AI が参加を頼むときに matomezu が行うアクションのうち make-participant）は、参加が確定する前にも行える
const joinsWithoutParticipation = (def: ActionDef): boolean => def.runsWhenAIJoins === "make-participant"

// コントロールセンターが、対象の種類（対象の定義）のアクションを全部許すか
const allowsSubject = (center: ControlCenterDef, target: string): boolean =>
  center.subjects === "all" ? !BASE_TARGETS.includes(target) : (center.subjects?.includes(target as SubjectId) ?? false)

// コントロールセンターがアクションを許すかのステップ。アクションの writes の種類も、全部許されている必要がある（コントロールセンターの actions に並べたアクションも、
// 変える別の種類は許されていなければ使えない）。フォローステップが応じて書く種類は数えない（応じる側の持ち主が、誰が変えても同じに応じる物）
const centerSteps = (def: ActionDef, center: ControlCenterDef): Step<boolean>[] => [
  {
    from: { source: "controlCenter", id: center.id, field: "actions" },
    value:
      (center.actions.includes(def.id as ActionId) || allowsSubject(center, def.target)) &&
      (def.writes ?? []).every(s => allowsSubject(center, s))
        ? true
        : null,
  },
]

// 利用者の設定の項目ごとのステップ: AI が利用者だけの項目を変えるか（項目の userOnly）と、コントロールセンターが変えさせない項目か（fixedUserSettings）。
// 機能台帳に無い項目は見ない（アクションが断る）
function userSettingSteps(
  catalog: CoreCatalog,
  ids: readonly string[],
  actor: Actor,
  center: ControlCenterDef,
): { userOnly: Step<boolean>[]; fixed: Step<boolean>[] } {
  const known = ids.filter(id => catalog.userSettings.has(id))
  return {
    userOnly: known.map(id => ({
      from: { source: "userSetting", id, field: "userOnly" },
      value: !isUser(actor) && catalog.userSettings.get(id)?.userOnly ? false : null,
    })),
    fixed: known.map(id => ({
      from: { source: "controlCenter", id: center.id, field: "fixedUserSettings", setting: id },
      value: (center.fixedUserSettings as readonly string[] | undefined)?.includes(id) ? false : null,
    })),
  }
}

// アクションの許可: 表にあるか → AI が利用者だけのアクション・項目を頼んだか → 認可ステップ（ブックがあるとき）→
// ブック・ページ・アノテーションが対象なら所が名指すページのタイプ（名指さなければ、タイプに依らない付く先）、そのほかが対象ならコントロールセンター（変えさせない項目 → アクションを使えるか）
function action(
  catalog: CoreCatalog,
  q: Extract<Query, { kind: "action" }>,
  ctx: Pick<ActionContext, "controlCenter">,
): Inspected<boolean> {
  const controlCenter = ctx.controlCenter
  const def: ActionDef | undefined = catalog.actions.get(q.action)
  const known: Step<boolean> = {
    from: { source: "catalog", table: "actions", id: q.action },
    value: def ? null : false,
  }
  if (!def) return decide([known])
  const userOnly: Step<boolean> = {
    from: { source: "action", id: def.id, field: "userOnly" },
    value: def.userOnly && !isUser(q.actor) ? false : null,
  }
  const visitorLocal: Step<boolean> = {
    from: { source: "action", id: def.id, field: "visitorLocal" },
    value: isVisitor(q.actor) && !def.visitorLocal ? false : null,
  }
  const participation: Step<boolean> = {
    from: { source: "participation", id: def.id, because: "not-joined" },
    value: !canAct(q.actor) && !joinsWithoutParticipation(def) ? false : null,
  }
  const { book, settings, where, record, page, place } = q
  const permitted = book
    ? permissionSteps(catalog, permissionQuery(def, book, where, q.actor, ctx), ctx)
    : place
      ? permissionSteps(catalog, { kind: "place", action: def, ...place, actor: q.actor }, ctx)
      : page
        ? permissionSteps(
            catalog,
            { kind: "page", action: def, ...page, page: pageMetaOf(page.page), actor: q.actor },
            ctx,
          )
        : record && catalog.subjects.has(record.subject ?? def.target)
          ? permissionSteps(
              catalog,
              {
                kind: "record",
                action: def,
                subject: record.subject ?? def.target,
                def: catalog.subjects.get(record.subject ?? def.target) as SubjectDef,
                record: record.record,
                refs: record.refs,
                actor: q.actor,
              },
              ctx,
            )
          : []
  if (q.annotated && (book || page))
    return decide([known, visitorLocal, userOnly, participation, ...permitted, ...bookSteps(catalog, def)])
  if (isInOutermost(def.target))
    return book
      ? decide([known, visitorLocal, userOnly, participation, ...permitted, ...placeSteps(catalog, def, book, where)])
      : page
        ? decide([
            known,
            visitorLocal,
            userOnly,
            participation,
            ...permitted,
            ...typeSteps(def, pageType(catalog, page.page.type)),
          ])
        : record
          ? decide([known, visitorLocal, userOnly, participation, ...permitted, ...recordSteps(catalog, def, record)])
          : decide([known, visitorLocal, userOnly, participation])
  const center = controlCenter === NO_CONTROL_CENTER ? undefined : catalog.controlCenters.get(controlCenter)
  if (!center)
    return decide([
      known,
      visitorLocal,
      userOnly,
      participation,
      { from: { source: "controlCenter", id: null }, value: false },
    ])
  const items = userSettingSteps(catalog, def.target === "settings" ? (settings ?? []) : [], q.actor, center)
  return decide([
    known,
    visitorLocal,
    userOnly,
    participation,
    ...items.userOnly,
    ...permitted,
    ...items.fixed,
    ...centerSteps(def, center),
  ])
}

// 認可ステップを除いて決めた答え（タイプなどで使えるか。認可ステップが止めているかは見ない）
export const withoutPermissions = (answer: Inspected<boolean>): Inspected<boolean> =>
  decide(answer.steps.filter(s => s.from.source !== "permission"))

// 使えるかの答え（matomezu/ui の Allowed など）の permission の、止めたのが認可ステップでない（タイプなどで使えない）ときの値
export const NO_PERMISSION = "none"

// 答えを止めたのが認可ステップなら、そのステップの id（使えるか、ほかのステップが止めたなら null）
export const deniedBy = (answer: Inspected<boolean>): string | null =>
  answer.value === false && answer.decidedBy?.source === "permission" ? answer.decidedBy.id : null

// 止めたのが、ビジターの窓が行えないアクションだからか（visitorLocal のステップ）
export const refusedToVisitor = (answer: Inspected<boolean>): boolean =>
  answer.value === false && answer.decidedBy?.source === "action" && answer.decidedBy.field === "visitorLocal"
