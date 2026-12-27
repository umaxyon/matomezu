// プラグインの見た目が使うフック（matomezu/ui）: 描いている場所（ui/scope.tsx）から、約束のものだけを引く。状態を丸ごとは見せない。
// 読む物（ブック・ページ・アイテム）は描くページから、操作（アクション・ステージごとのプラグイン状態・紙をずらす量など）は向け先から引く。
// ステージは読むだけの StageView（プラグインが持つ状態は ui/plugin-state-hooks.ts の usePluginState・useSetPluginState）、ほかに機能台帳と利用者の設定。データを変える入口は usePerform（アクション）だけ。

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react"
import { type Actor, isVisitor } from "../core/actor"
import { withSettings } from "../core/book"
import type { BookOn } from "../core/book-annotation"
import type { ActionId, CommandId, ItemId } from "../core/catalog"
import type { CoreCatalog } from "../core/core-catalog"
import { type ActionOn, isInOutermost, isOnPage, type PageTarget } from "../core/def/action"
import type { ShapeData } from "../core/def/item"
import type { Where } from "../core/def/permission-scope"
import { pageIn } from "../core/folders"
import { holdsContents } from "../core/folders-books"
import { binderBackgroundIdOf } from "../core/folders-tree"
import type { Point, Size } from "../core/geom"
import type { Lang } from "../core/i18n/i18n"
import { deniedBy, NO_PERMISSION } from "../core/inspect"
import { openablePage, openablePageMeta } from "../core/library"
import type { ArgsOf, TargetOf } from "../core/perform"
import { openedAnswer, type PermitContext, type Permitted } from "../core/perform-permit"
import { type NoPage, noPage } from "../core/perform-refusals"
import { permittedIn, type World } from "../core/perform-world"
import { findShape, type ItemPage, NO_ITEM, type PlacedOf, slideOf } from "../core/placed"
import type { RecordOn } from "../core/record-annotation"
import { SOURCE, sourceOf } from "../core/record-source"
import type { BinderEntry, Book } from "../core/schema/book"
import type { Page } from "../core/schema/page"
import { type Settings, userSetting } from "../core/settings"
import { pageWithDraft } from "../core/shown-draft"
import {
  askedOutermostOf,
  editingDraftOf,
  NO_AREA,
  NO_EDITING_DRAFT,
  NO_PAGE,
  NO_PAPER,
  NO_STAGE,
  NOTHING_OPENED,
  ORIGIN,
  openedEntry,
  openedPageById,
  type Stage,
  shownPageId,
  stageBlocks,
  toPaper,
} from "../core/stage"
import { usedPageIds, usedPagesOf } from "../core/used-pages"
import { stageIn } from "../core/window"
import type { StageView } from "../core/workspace"
import {
  type BoundPlaceActions,
  boundActions,
  type Performed,
  REFUSED_WINDOW_ACTIONS,
  type WindowActions,
  windowActionsOf,
} from "../store/actions"
import { NO_BOOK, NO_OUTSIDE_BINDER } from "../store/commands/def"
import { NO_DIALOG_PREVIEW } from "../store/dialogs"
import { worldOf } from "../store/world"
import { stageViewIn, useStageAt } from "./at-hooks"
import { useSettledPick } from "./pick-store"
import type { UiCatalog } from "./plugin"
import { bookOf, openedOf, openedPageIn, outsideBinderOf, pageOf, useAt, useScope, useStageId } from "./scope"
import {
  useActor,
  useCatalog,
  useControlCenter,
  useMatomezuState,
  useReadState,
  useStateWithHidden,
  useStoreActions,
  useUiCatalog as useUi,
} from "./store-context"

// 描くページのブック（開いている物がブックでなければ NO_BOOK）
export function useBook(): Book | typeof NO_BOOK {
  const scope = useScope()
  return useMatomezuState(s => bookOf(s, scope) ?? NO_BOOK)
}

// 書庫の id のブック（無いブック・ゴミ箱のブックなら NO_BOOK）。開いていないブックの中身を読むのに使う
export function useBookById(id: string): Book | typeof NO_BOOK {
  return useMatomezuState(s => s.books[id] ?? NO_BOOK)
}

// 描くページのステージエントリが、ブックの外のバインダなら、そのバインダ（中のページごと。ブックやブックの外のページを開いている・何も開いていなければ NO_OUTSIDE_BINDER）
export function useOutsideBinder(): BinderEntry | typeof NO_OUTSIDE_BINDER {
  const scope = useScope()
  return useMatomezuState(s => outsideBinderOf(s, scope) ?? NO_OUTSIDE_BINDER)
}

// 描くページ（ページを持たないブック・ページを開いていなければ NO_PAGE）
export function usePage(): ItemPage | typeof NO_PAGE {
  const scope = useScope()
  return useMatomezuState(s => pageOf(s, scope) ?? NO_PAGE)
}

// 描くページのステージが開いている物の中の、id のページ（開いている物に無いページ・何も開いていなければ NO_PAGE）
export function usePageById(id: string): ItemPage | typeof NO_PAGE {
  const scope = useScope()
  return useMatomezuState(s => openedPageIn(s, scope, id) ?? NO_PAGE)
}

// 置いた形 shape が描くのに使うほかのページ id（定義の drawsFrom が答えた物だけ。ほかの id・書庫に無い・届いていなければ NO_PAGE）。
// 描いている間は、そのページを入れているステージエントリの中身を持つ。書庫に無い渡されたページ（GivenPageScope）の中では、渡された読み口から引く
export function useUsedPage(shape: ShapeData, id: string): Page | typeof NO_PAGE {
  const catalog = useCatalog().core
  const scope = useScope()
  // 書庫に無い渡されたページ（作例など）は、渡された読み口から引き、ストアを引かない
  const given = scope.page?.from === "given" ? scope.page.look : null
  const page = useMatomezuState(s =>
    usedPagesOf(catalog, shape, given ?? (p => openablePage(s, p)?.page ?? NO_PAGE)).page(id),
  )
  const used = given === null && usedPageIds(catalog, shape).has(id)
  const entry = useMatomezuState(s => (used ? (openablePageMeta(s, id)?.outermost.id ?? null) : null))
  const { holdContents } = useActions()
  useEffect(() => (entry ? holdContents([entry]) : undefined), [entry, holdContents])
  return page
}

// 描くページのステージが開いている物の中の、ページ page のアイテム item（どの深さの子の形も、ページの slide の形も。無いか、id が Id のアイテムでなければ NO_ITEM）。
// id には、同じダイアログで編集する何種類かのアイテムの id の並びも渡せる（並びのどれかのアイテムでなければ NO_ITEM）
export function useItem<Id extends ItemId>(
  page: string,
  item: string,
  id?: Id | readonly Id[],
): PlacedOf<Id> | typeof NO_ITEM {
  const scope = useScope()
  return useMatomezuState(s => {
    const p = openedPageIn(s, scope, page)
    // ページのアイテムか、どの深さの子の形か、ページの slide の形
    const shape = p ? findShape(p, item) : NO_ITEM
    const found =
      p &&
      (p.items?.find(i => i.id === item) ??
        (shape === NO_ITEM ? undefined : shape.shape) ??
        slideOf(p).find(s => s.id === item))
    const wanted = id === undefined || (typeof id === "string" ? [id] : id).some(i => i === found?.item)
    return found && wanted ? (found as unknown as PlacedOf<Id>) : NO_ITEM
  })
}

// 描くページのブックに、ダイアログの下書き（ブックの設定の項目の、まだ確定していない値）を重ねたブック。プレゼンテーションが描くのに使う（開いている物がブックでなければ NO_BOOK）
export function useShownBook(): Book | typeof NO_BOOK {
  const book = useBook()
  const preview = useMatomezuState(s => s.dialog?.preview ?? NO_DIALOG_PREVIEW)
  return useMemo(() => {
    if (
      book === NO_BOOK ||
      preview === NO_DIALOG_PREVIEW ||
      preview.outermost !== book.id ||
      preview.item !== undefined ||
      preview.page !== undefined
    )
      return book
    return withSettings(book, preview.props)
  }, [book, preview])
}

// 描くページに、下書き（まだ確定していない値）を重ねたページ: ダイアログの下書き（アイテムの項目と中身、ページの設定の項目）と、
// 描くステージのその場の編集の下書きを、この順に重ねる（core/shown-draft.ts の pageWithDraft）。
// ページの設定の項目の下書きは、ページを名指した下書きならそのページにだけ、ページを名指さない下書き（ブックのページをまとめて変えるダイアログ）なら、そのブックのどのページにも重ねる。
// プレゼンテーションが描くのに使う（ページを開いていなければ NO_PAGE）
export function useShownPage(): ItemPage | typeof NO_PAGE {
  const page = usePage()
  const scope = useScope()
  const outermost = useMatomezuState(s => openedOf(s, scope)?.outermost)
  const preview = useMatomezuState(s => s.dialog?.preview ?? NO_DIALOG_PREVIEW)
  const editing = useMatomezuState(s => {
    const st = scope.page?.from === "stage" ? stageIn(s.window, scope.page.stage) : undefined
    return st ? editingDraftOf(st) : NO_EDITING_DRAFT
  })
  return useMemo(() => {
    if (page === NO_PAGE) return page
    const drafted =
      preview !== NO_DIALOG_PREVIEW && preview.outermost === outermost ? pageWithDraft(page, preview) : page
    return editing === NO_EDITING_DRAFT ? drafted : pageWithDraft(drafted, editing)
  }, [page, outermost, preview, editing])
}

// ページ page を入れているバインダのバインダ背景のページ（バインダ背景を持たない・page が NO_PAGE なら NO_PAGE）。
// その場の編集の下書きは、描く所のステージがバインダ背景を直している間だけ重ねる
export function useBinderBackgroundPage(page: string): ItemPage | typeof NO_PAGE {
  const scope = useScope()
  const background = useMatomezuState(s => {
    const id = page === NO_PAGE ? undefined : binderBackgroundIdOf(s.folders, page)
    return (id !== undefined && pageIn(s.pages, id)) || NO_PAGE
  })
  const editing = useMatomezuState(s => {
    const st = scope.page?.from === "stage" ? stageIn(s.window, scope.page.stage) : undefined
    return st?.edits === "binder-background" ? editingDraftOf(st) : NO_EDITING_DRAFT
  })
  return useMemo(
    () => (background === NO_PAGE || editing === NO_EDITING_DRAFT ? background : pageWithDraft(background, editing)),
    [background, editing],
  )
}

// アクションを行えるか（認可ステップも見る）: 使えれば ok、認可ステップが止めたなら permission にそのステップの id（タイプなどで使えなければ null）。
// ブックかページが対象のアクションは、向け先のステージで開いているブックの where の所で問う（where を渡さなければ、開いているページ）。
// 向け先が無い所（ステージの外で見るだけに描くページの中）では、行えない。
// 利用者の設定が対象のアクションは、where に変える項目の id（settings）を渡して問う。
// 止められたときに、薄くする・消すなどをどうするかは、使う側が決める。ただし hidden なら（ビジターの窓が行えないアクション）、それを行う物は出さない
// Allowed の permission の、止めたのが認可ステップでない（タイプなどで使えない）ときの値は NO_PERMISSION（core/inspect.ts）
export { NO_PERMISSION }
export type Allowed = { ok: true } | { ok: false; permission: string | typeof NO_PERMISSION; hidden: boolean }

export function useAllowed(action: ActionId, where?: Where | { settings: readonly string[] }): Allowed {
  const at = useAt()
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const settings = where && "settings" in where ? where.settings.join("\n") : undefined
  const place = where && !("settings" in where) ? where : undefined
  const ids = place?.ids?.join("\n")
  const answer = useStateWithHidden(s => {
    if (at === null) return NOT_ALLOWED // 向け先が無い所からは、何も行わない
    const st = stageIn(s.window, at)
    if (st && stageBlocks(catalog, st.mode.kind, action)) return NOT_ALLOWED
    const o = st?.opened
    const asked = askedOutermostOf(s, o)
    const shown = shownPageId(o ?? NOTHING_OPENED)
    const page = place?.page ?? (shown === NO_PAGE ? undefined : shown)
    const on = { ...(page ? { page } : {}), ...(ids ? { ids: ids.split("\n") } : {}) }
    const changed = settings === undefined ? {} : { settings: settings === "" ? [] : settings.split("\n") }
    // 認可ステップが readsSubjects で読むレコードは、今のレコードから引く（行うときと同じ）
    const ctx = { controlCenter, actor, [SOURCE]: sourceOf(s.records) }
    const done = openedAnswer(catalog, action, asked, on, ctx, changed)
    return done.value === true ? OK : visitorRefused(catalog, action, actor) ? HIDDEN : (deniedBy(done) ?? NOT_ALLOWED)
  })
  return allowedOf(answer)
}

// 答えは文字にして比べ、変わったときだけ描き直す（OK は使える、NOT_ALLOWED はタイプなどで使えない、HIDDEN はビジターの窓が行えない、ほかは止めた認可ステップの id）
const OK = ""
const NOT_ALLOWED = "-"
const HIDDEN = "~"
// アクション asked を文脈 given で行えるかの答え（上の文字）
function permittedAnswer(
  world: World,
  asked: { action: string; args: unknown; on?: ActionOn | undefined },
  given: PermitContext,
): string {
  const done: Permitted | { ok: false; reason: string } = permittedIn(world, asked.action, asked.args, asked.on, given)
  if (done.ok) return OK
  if (visitorRefused(given.catalog, asked.action, given.actor)) return HIDDEN
  return done.reason === "denied" && "permission" in done ? done.permission : NOT_ALLOWED
}
const allowedOf = (answer: string): Allowed =>
  answer === OK
    ? { ok: true }
    : {
        ok: false,
        permission: answer === NOT_ALLOWED || answer === HIDDEN ? NO_PERMISSION : answer,
        hidden: answer === HIDDEN,
      }

// アクター actor がビジターで、アクション action がその窓の中だけで行えるアクション（visitorLocal）でないか
const visitorRefused = (catalog: CoreCatalog, action: string, actor: Actor): boolean =>
  isVisitor(actor) && catalog.actions.get(action)?.visitorLocal !== true

// 行えるかを問うときに、まだ決まらない引数（足す物の名前・書く文など）に入れる値。行えるかがその引数の値に依らないアクションにだけ使う
export const PROBE_ARG = "-"

// アクション action を引数 args で、行うときと同じ形（ブックかアノテーションが対象なら on のブック、ページが対象なら on のページ）で行えるか（認可ステップも見る。答えは useAllowed と同じ形）。
// どのブックに問うかは、アクションの許可スコープ（permissionScope）と引数、ブックかページが対象なら on で決まるので、ステージが開いていないブックにも問える。
// 引数がまだ決まらない所: 行えるかがその引数の値に依らなければ、その引数を PROBE_ARG にして問う。依るなら（ドラッグを始める前の置き先など）、useAllowed で問う
export function useAllowedOn<Id extends ActionId>(action: Id, args: ArgsOf<Id>, on?: ActionOn): Allowed {
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const answer = useStateWithHidden(s => {
    return permittedAnswer(worldOf(s), { action, args, on }, { catalog, controlCenter, actor })
  })
  return allowedOf(answer)
}

// アクション action を引数 args でレコード records のそれぞれに行えるか（行える物の id の集まり。数の決まらないレコードに useAllowedOn を問うとき用）
export function useAllowedOnRecords<Id extends ActionId>(
  action: Id,
  args: ArgsOf<Id>,
  records: readonly string[],
): ReadonlySet<string> {
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const allowed = useStateWithHidden(s => {
    const world = worldOf(s)
    return records
      .filter(record => permittedIn(world, action, args, { record }, { catalog, controlCenter, actor }).ok)
      .join("\n")
  })
  return useMemo(() => new Set(allowed === "" ? [] : allowed.split("\n")), [allowed])
}

// アクションと引数と対象の組 asks のそれぞれを行えるか（同じ順の Allowed の並び。数の決まらない組に useAllowedOn を問うとき用。答えが変わらなければ同じ並びを返す）
export function useAllowedEach(
  asks: readonly { action: string; args: unknown; on?: ActionOn | undefined }[],
): readonly Allowed[] {
  const catalog = useCatalog().core
  const controlCenter = useControlCenter()
  const actor = useActor()
  const answers = useStateWithHidden(s => {
    const world = worldOf(s)
    return asks.map(a => permittedAnswer(world, a, { catalog, controlCenter, actor })).join("\u0000")
  })
  return useMemo(() => (asks.length === 0 ? [] : answers.split("\u0000").map(allowedOf)), [answers, asks.length])
}

// 向け先のステージ（読むだけ。向け先がステージでなければ NO_STAGE。ステージの外で見るだけに描くページの中でも NO_STAGE）。紙をずらしただけでは描き直さない
export function useStage(): StageView | typeof NO_STAGE {
  return useStageAt(useStageId())
}

// 向け先のステージ（StageView。向け先がステージでなければ NO_STAGE）から pick で選んだ分。選んだ分が値で前と同じなら描き直さない
// （紙に置いた形のビューが、自分の形を選んでいるかなど、要る分だけを読む）
export function useStagePick<T>(pick: (at: StageView | typeof NO_STAGE) => T): T {
  const stage = useStageId()
  const catalog = useCatalog().core
  const actor = useActor()
  return useMatomezuState(useSettledPick(s => pick(stageViewIn(catalog, s, stage, actor))))
}

// 向け先のステージ（StageView。向け先がステージでなければ NO_STAGE）を読む関数（描き直さない。押したときの選択を読むときなど、イベントの中で読む）
export function useReadStageView(): () => StageView | typeof NO_STAGE {
  const stage = useStageId()
  const catalog = useCatalog().core
  const actor = useActor()
  const read = useReadState()
  return useCallback(() => stageViewIn(catalog, read(), stage, actor), [catalog, read, stage, actor])
}

// ステージ stage が開いている物の中身を、窓が全部持っているか（何も開いていない・無いステージなら持っているとする）。持つまで、ステージは中身を描かない
export function useHoldsContents(stage: string): boolean {
  return useMatomezuState(s => {
    const entry = openedEntry(stageIn(s.window, stage)?.opened)
    return !entry || holdsContents(s, entry.id)
  })
}

// プレゼンテーションのビューやレイヤーが、貼り付けのコマンド command（Ctrl+V など）で貼ったファイルを受ける（コマンドが、クリップボードの passFiles で、呼ばれたステージのビューに渡す）。
// 受けるのは、描いている向け先のステージで貼ったときだけ。receive は描くたびに替わってよい（最後に描いた物で受ける）
export function useFilePaste(command: CommandId, receive: (files: readonly File[]) => void): void {
  const stage = useStageId()
  const { receivePastedFiles } = useStoreActions()
  const latest = useRef(receive)
  latest.current = receive
  useEffect(() => {
    if (stage === NO_STAGE) return
    return receivePastedFiles(stage, command, files => latest.current(files))
  }, [receivePastedFiles, stage, command])
}

// 同じく、貼り付けのコマンド command が確かめて渡した写し（クリップボードの passClip）を受ける（ポインタの所に貼るなど。中身は、渡したコマンドが確かめた形）
export function useClipPaste(command: CommandId, receive: (data: unknown) => void): void {
  const stage = useStageId()
  const { receivePastedClip } = useStoreActions()
  const latest = useRef(receive)
  latest.current = receive
  useEffect(() => {
    if (stage === NO_STAGE) return
    return receivePastedClip(stage, command, data => latest.current(data))
  }, [receivePastedClip, stage, command])
}

// プレゼンテーションのビューが、向け先のステージに描く広さ（可変ページで、印刷区画を並べた広さ）を知らせる。NO_AREA なら紙 1 枚。
// 位置をデータに持たないプレゼンテーションは、描く中身を右・下へずらした量 origin（印刷区画の数）も知らせる（変わったら、ステージがパンを合わせる）。
// 広さかずらした量が変わったときだけ知らせ、ビューが消えたら紙 1 枚に戻す。ずらす量の範囲・紙の枠・全体を収める倍率・ミニマップは、この広さで決まる。
// 向け先がステージでない所（ステージの外で見るだけに描くページの中）では、何も知らせない
export function useStageArea(area: Size | typeof NO_AREA, origin: Point = ORIGIN): void {
  const stage = useStageId()
  const { setStageArea } = useStoreActions()
  const w = area === NO_AREA ? undefined : area.w
  const h = area === NO_AREA ? undefined : area.h
  const ox = origin.x
  const oy = origin.y
  useLayoutEffect(() => {
    if (stage !== NO_STAGE) setStageArea(stage, w !== undefined && h !== undefined ? { w, h } : null, { x: ox, y: oy })
  }, [setStageArea, stage, w, h, ox, oy])
  useLayoutEffect(
    () => () => {
      if (stage !== NO_STAGE) setStageArea(stage, null)
    },
    [setStageArea, stage],
  )
}

// useStagePan の、ずらす量を追っていないときの値
export const PAN_NOT_WATCHED = "not-watched"

// 向け先のステージの紙をずらす量（向け先がステージでなければ NO_STAGE）。ずらすたびに描き直す（紙を置く所など、ずらす量で描くものが使う）。
// watch が false の間は PAN_NOT_WATCHED を返し、ずらしても描き直さない（ドラッグの間だけ追うときなど）
export function useStagePan(): Point | typeof NO_STAGE
export function useStagePan(watch: boolean): Point | typeof NO_STAGE | typeof PAN_NOT_WATCHED
export function useStagePan(watch = true): Point | typeof NO_STAGE | typeof PAN_NOT_WATCHED {
  const stage = useStageId()
  return useMatomezuState(s =>
    !watch ? PAN_NOT_WATCHED : stage === NO_STAGE ? NO_STAGE : (stageIn(s.window, stage)?.pan ?? NO_STAGE),
  )
}

// 表示領域の中の点（左上から）を、向け先のステージの今の紙の上の点に直す関数（描き直さない。押した所を直すときなど、イベントや effect の中で使う）。
// 向け先がステージでないか、紙が無ければ NO_PAPER
export function useToPaper(): (p: Point) => Point | typeof NO_PAPER {
  const stage = useStageId()
  const read = useReadState()
  return useCallback(
    (p: Point) => {
      const st = stage === NO_STAGE ? undefined : stageIn(read().window, stage)
      return st ? toPaper(st, p) : NO_PAPER
    },
    [read, stage],
  )
}

// 向け先のステージの表示領域の大きさ（向け先がステージでない・まだ測っていなければ NO_STAGE）。紙をずらしただけでは描き直さない
export function useStageViewSize(): Size | typeof NO_STAGE {
  const stage = useStageId()
  const w = useMatomezuState(s => (stage === NO_STAGE ? -1 : (stageIn(s.window, stage)?.view?.w ?? -1)))
  const h = useMatomezuState(s => (stage === NO_STAGE ? -1 : (stageIn(s.window, stage)?.view?.h ?? -1)))
  return useMemo(() => (w < 0 ? NO_STAGE : { w, h }), [w, h])
}

// 向け先のステージの今を読む関数（描き直さない。イベントや effect の中で読む）。向け先がステージでなければ NO_STAGE
export function useReadStage(): () => Stage | typeof NO_STAGE {
  const stage = useStageId()
  const read = useReadState()
  return useCallback(() => (stage === NO_STAGE ? NO_STAGE : (stageIn(read().window, stage) ?? NO_STAGE)), [read, stage])
}

// 向け先のステージの今の紙をずらす量を読む関数（描き直さない。押した所を紙の上の点に直すときなど、イベントや effect の中で読む）。向け先がステージでなければ NO_STAGE
export function useLatestPan(): () => Point | typeof NO_STAGE {
  const stage = useStageId()
  const read = useReadState()
  return useCallback(
    () => (stage === NO_STAGE ? NO_STAGE : (stageIn(read().window, stage)?.pan ?? NO_STAGE)),
    [read, stage],
  )
}

// 描いている場所（ui/scope.tsx）から呼ぶ画面の操作: 窓に向ける操作はそのまま、場所に向ける操作は、向け先（ステージかスクリーン）に向けた形（第 1 引数が無い）。
// 向け先が無い所（ステージの外で見るだけに描くページの中）では、どの操作も何もしない（アクションは no-book で断る）。
// 場所を第 1 引数に取る素の操作（ui/store-context.tsx の useStoreActions）は、土台と骨組みだけが使う
export function useActions(): WindowActions & BoundPlaceActions {
  const actions = useStoreActions()
  const at = useAt()
  const nowhere = useScope().actsOn.kind === "none"
  return useMemo(
    () => ({ ...(nowhere ? REFUSED_WINDOW_ACTIONS : windowActionsOf(actions)), ...boundActions(actions, at) }),
    [actions, at, nowhere],
  )
}

// 機能台帳（定義の表。読むだけ。コマンドの ctx.catalog と同じ物）
export function useCoreCatalog(): CoreCatalog {
  return useCatalog().core
}

// 見た目の表（ほかのプラグインのアイテムを描くプレゼンテーションが使う。読むだけ）
export function useUiCatalog(): UiCatalog {
  return useUi()
}

// 利用者の設定: 今の言語と、利用者の設定の項目の id → 残した値（機能台帳に無い項目・形に合わない値もそのまま）
export function useSettings(): { lang: Lang; values: Settings } {
  const lang = useMatomezuState(s => s.lang)
  const values = useMatomezuState(s => s.settings)
  return useMemo(() => ({ lang, values }), [lang, values])
}

// 利用者の設定の項目 id の値（値が無いか形に合わなければ既定。既定も無い・機能台帳に無い項目なら undefined）
export function useUserSetting(id: string): unknown {
  const catalog = useCatalog().core
  const values = useMatomezuState(s => s.settings)
  return useMemo(() => userSetting(catalog, values, id), [catalog, values, id])
}

// ページかページのアノテーションが対象のアクションの id（usePerform で宛先のページを渡す物）
export type PageActionId = { [K in ActionId]: TargetOf<K> extends PageTarget ? K : never }[ActionId]
// アノテーションが対象のアクションの id（usePerform で宛先にレコードも渡せる物）
export type AnnotationActionId = { [K in ActionId]: TargetOf<K> extends "annotations" ? K : never }[ActionId]
// usePerform が返す、アクションを行う関数: ページが対象のアクションは宛先のページ on を渡し、アノテーションが対象のアクションはレコード RecordOn も渡せ、ほかのアクションは渡さない
// （型引数のままの id でも、ページが対象のアクションだと言えれば on を渡せるよう、呼び方を分ける）
export interface PerformInStage {
  <Id extends PageActionId>(action: Id, args: ArgsOf<Id>, on: { page: string }): Performed<Id>
  <Id extends AnnotationActionId>(action: Id, args: ArgsOf<Id>, on: RecordOn | BookOn): Performed<Id>
  <Id extends Exclude<ActionId, PageActionId>>(action: Id, args: ArgsOf<Id>): Performed<Id>
}

// アクションを行う関数。向け先のステージが開いているステージエントリ（ブックか、ブックの外のページ・バインダ）か、宛先に渡したレコードに行う（ブック・ページ・アノテーションが対象でないアクションは、ブックを渡さずに行う）。データを変える入口はこれだけ。
// ページとページのアノテーションが対象のアクションは、宛先のページを on に渡す（開いているブックのページか、開いているブックの外のページだけ。ほかのページなら no-page を返す）。
// ブックが対象のアクションは、ブックかブックの外のバインダを開いたステージから、その id を宛先に行う（ブックにだけ行えるアクションをブックの外のバインダに行えば、perform が断る）。ブックの外のページを開いたステージからは行わず、no-book を返す。
// アノテーションが対象のアクションは、宛先にレコード（RecordOn）を渡せば、そのレコードのアノテーションに行う（ステージでない所、道具を使うスクリーンからも。行えるかは perform が問う）。
// 向け先が無い所（ステージの外で見るだけに描くページの中）からは行わず、no-book を返す。
// 印刷プレビューの間のステージからは、ブックを変えるアクションを行わず print-preview を返す（core/stage.ts の stageBlocks）
export function usePerform(): PerformInStage {
  const aim = useAim()
  const { perform } = useStoreActions()
  return useMemo(
    () =>
      <Id extends ActionId>(
        action: Id,
        args: ArgsOf<Id>,
        ...[on]: [on?: { page: string } | RecordOn | BookOn]
      ): Performed<Id> => {
        const loose = perform as (id: string, args: unknown, on?: ActionOn) => Performed<Id>
        const aimed = aim(action, on)
        return "refused" in aimed ? aimed.refused : loose(action, args, aimed.on)
      },
    [perform, aim],
  )
}

// アクションを行わずに、行ったらどうなるかを確かめる関数（usePerform と同じ向け先で）。
// 変えたらすぐ書く入力Formが、書けない選択肢を前もって押せなくするのに使う。プラグイン API には出さない（ProbeActions と同じ）
export function useTryPerform() {
  const aim = useAim()
  const { tryPerform } = useStoreActions()
  return useMemo(
    () =>
      <Id extends ActionId>(action: Id, args: ArgsOf<Id>, on?: { page: string }) => {
        const loose = tryPerform as (id: string, args: unknown, on?: ActionOn) => ReturnType<typeof tryPerform<Id>>
        const aimed = aim(action, on)
        return "refused" in aimed ? aimed.refused : loose(action, args, aimed.on)
      },
    [tryPerform, aim],
  )
}

// usePerform と useTryPerform の向け先: 向け先のステージから、アクション action を宛先 on に向けたときの、store に渡す宛先（行えなければ、その断り）
type Aimed = { on: ActionOn | undefined } | { refused: NoPage | { ok: false; reason: "no-book" | "print-preview" } }
function useAim(): (action: ActionId, on: { page: string } | RecordOn | BookOn | undefined) => Aimed {
  const at = useAt()
  const read = useReadState()
  const catalog = useCatalog().core
  const entry = useMatomezuState(s => (at === null ? undefined : openedEntry(stageIn(s.window, at)?.opened)?.id))
  const outsidePage = useMatomezuState(s => at !== null && openedEntry(stageIn(s.window, at)?.opened)?.kind === "page")
  const mode = useMatomezuState(s => (at === null ? undefined : stageIn(s.window, at)?.mode.kind) ?? "edit")
  return useCallback(
    (action, on) => {
      if (at === null) return { refused: { ok: false, reason: "no-book" } } // 向け先が無い所からは、何も行わない
      if (stageBlocks(catalog, mode, action)) return { refused: { ok: false, reason: "print-preview" } }
      const target = catalog.actions.get(action)?.target
      if (on && "record" in on) return { on: { subject: on.subject, record: on.record } }
      if (on && "book" in on) return { on: { book: on.book } }
      if (!isInOutermost(target)) return { on: undefined }
      if (entry === undefined) return { refused: { ok: false, reason: "no-book" } }
      // ブックが対象のアクションは、ブックの外のページを開いたステージからは行えない
      if (!isOnPage(target))
        return outsidePage ? { refused: { ok: false, reason: "no-book" } } : { on: { book: entry } }
      return on && "page" in on && openedPageById(read(), { outermost: entry }, on.page)
        ? { on }
        : { refused: noPage(on && "page" in on ? on.page : "") }
    },
    [catalog, entry, outsidePage, mode, at, read],
  )
}
