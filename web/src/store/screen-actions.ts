// スクリーン・ステージ・見え方・道具を変える操作（Actions のうち、主に窓 WindowState を変える物）: スクリーンを開く・閉じる、ステージを並べる・分ける、
// ステージに物を開く、ステージの見え方（倍率・ずらす量・印刷プレビュー・背景）と、選び・編集・置く道具と、右プレスメニューを開く・閉じる（picker）。
// 窓を読み直さずにホストクライアントへ頼む数（履歴の置き換え・印刷・戻る: historyReplaces・printRequests・backRequests）を足す物もここに置く。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import { findReference } from "../core/book"
import { openableBookMetaIn, outsideBinderMetaIn, outsidePageMetaIn } from "../core/folders-tree"
import { openablePageMeta } from "../core/library"
import type { Stage } from "../core/stage"
import { NOTHING_OPENED, openedBookMeta, openedEntry } from "../core/stage"
import {
  closePrintPreview,
  endBackground,
  openPrintPreview,
  previewEditing,
  select,
  setEditing,
  setPreviewArea,
  setPrintRange,
  startBackground,
  stopPlacing,
} from "../core/stage-mode"
import { openBook, openOutsideBinder, openOutsidePage } from "../core/stage-open"
import { panBy, resetView, resize, setArea, setReferenceArea, setStart, zoomTo } from "../core/stage-viewport"
import {
  closeScreen,
  currentStageOf,
  issueStage,
  latestScreenOf,
  makeCurrent,
  mapBookScreenOfStage,
  mapScreen,
  mapScreenOfStage,
  mapScreens,
  markedTransient,
  NO_SCREEN_DEF,
  type OpenedScreen,
  openScreen,
  screenOfStage,
  setArrangement,
  shownBook,
  shownOutsideBinder,
  shownOutsidePage,
  stageIn,
  stagesDefOf,
  type WindowState,
  withinLimits,
  withScreenProps,
} from "../core/window"
import {
  close,
  currentStage,
  evenDivider,
  focus,
  MAX_STAGES,
  mapStage,
  moveDivider,
  showBinder,
  showPage,
  showReference,
  split,
  togglePlacing,
  unsplit,
  type Workspace,
} from "../core/workspace"
import { type Actions, SCREEN_REFUSED } from "./actions"
import { type Defs, pickerButtonShown } from "./commands"
import { NO_STAGE, type OpenedPlace } from "./dialogs"
import { pickerOpenedAt } from "./picker"
import type { MatomezuState } from "./state"
import { setToolAt } from "./tools-at"

function samePlace(a: Stage, b: Stage): boolean {
  const left = a.opened
  const right = b.opened
  if (left === right) return true
  if (left === NOTHING_OPENED || right === NOTHING_OPENED || left.outermost.id !== right.outermost.id) return false
  switch (left.kind) {
    case "page":
      return right.kind === "page" && left.page === right.page
    case "binder":
      return right.kind === "binder" && left.binder === right.binder
    case "reference":
      return right.kind === "reference" && left.reference === right.reference && left.chosen === right.chosen
    case "none":
      return right.kind === "none"
  }
}

// 場所 at（スクリーンの id か、ステージの id）のスクリーン
const screenAt = (win: WindowState, at: string): OpenedScreen | undefined =>
  win.screens.find(s => s.id === at) ?? screenOfStage(win, at)

export type ScreenActions = Pick<
  Actions,
  | "openScreenId"
  | "openScreen"
  | "openTransientScreen"
  | "openTransientStage"
  | "keepTransientScreen"
  | "closeTransientScreen"
  | "showScreen"
  | "showBookStage"
  | "showOutsidePageStage"
  | "openOutsidePage"
  | "showOutsideBinderStage"
  | "openOutsideBinder"
  | "openToStage"
  | "showBook"
  | "setScreenProps"
  | "makeScreenCurrent"
  | "setScreenArrangement"
  | "replaceHistory"
  | "closeScreen"
  | "showStage"
  | "setNarrowForStages"
  | "splitStage"
  | "split"
  | "unsplit"
  | "moveDivider"
  | "evenDivider"
  | "closeStage"
  | "focusStage"
  | "openBook"
  | "openPage"
  | "openReference"
  | "openBinder"
  | "openPageById"
  | "resizeStage"
  | "setStageArea"
  | "setStageStart"
  | "panStageBy"
  | "zoomStage"
  | "resetStageView"
  | "openPrintPreview"
  | "closePrintPreview"
  | "setPrintRange"
  | "startBackground"
  | "endBackground"
  | "requestPrint"
  | "requestBack"
  | "setPreviewArea"
  | "setReferenceArea"
  | "setTool"
  | "togglePlacing"
  | "stopPlacing"
  | "select"
  | "setEditing"
  | "previewEditing"
  | "openPicker"
  | "closePicker"
>

export function screenActionsOf(deps: {
  defs: () => Defs
  getState: () => MatomezuState
  setState: (next: Partial<MatomezuState>) => void
  commit: (next: Partial<MatomezuState>) => void // 状態の差分を入れる（開けなくなったダイアログなどを閉じる。store.ts）
  inWindow: (stage: string) => boolean // ステージ stage が窓のどれかのブックスクリーンにあるか
  placeOpenedFrom: (at: string) => OpenedPlace | undefined
  screenHere: (def: string) => boolean // この窓に開くスクリーンの定義か（ビジターの窓は shownToVisitors の物だけ）
  visitorWindow: boolean
}): ScreenActions {
  const { getState, setState, commit, inWindow, placeOpenedFrom, screenHere, visitorWindow } = deps
  const catalog = () => deps.defs().catalog.core
  // いちばん最近カレントにしたブックスクリーンのステージの並びに操作をかける
  const withWorkspace = (change: (ws: Workspace) => Workspace) => withWindow(win => mapScreen(win, change))
  // ステージ stage を並べているブックスクリーンのステージの並びに操作をかける（どのブックスクリーンのステージでも届く）
  const withStageScreen = (stage: string, change: (ws: Workspace) => Workspace) =>
    withWindow(win => mapScreenOfStage(win, stage, change))
  // ステージ stage に操作をかける
  const withStage = (stage: string, change: (s: Stage) => Stage) =>
    withStageScreen(stage, ws => mapStage(ws, stage, change))
  const withWindow = (change: (win: WindowState) => WindowState) => {
    const { window: win } = getState()
    let next = change(win)
    // 幅を戻したときに左右を復元するのは、狭い間に別の物を開かなかったときだけ。
    // 倍率・表示位置や選択の変化は、開き直しに数えない
    if (next !== win && getState().narrowForStages) {
      next = mapScreens(next, ws => {
        if (ws.stages.length < 2) return ws
        const before = screenOfStage(win, ws.current)?.stages
        if (!before || before === ws) return ws
        return before.current !== ws.current || !samePlace(currentStage(before), currentStage(ws)) ? unsplit(ws) : ws
      })
    }
    if (next !== win) commit({ window: next })
  }
  // スクリーンを、一時スクリーンとして 1 枚開く（開いたままにする枚数を超えても、ほかを閉じない）
  const openTransient = (def: string, props: unknown) => {
    const opened = openScreen(getState().window, catalog(), def, props)
    const win = markedTransient(opened.win, catalog(), opened.id, true)
    commit({ window: win })
    return { win, id: opened.id }
  }
  // スクリーンの定義 def に渡す値 props を確かめた物（合わないか、この窓で開けない定義なら SCREEN_REFUSED）
  const fitting = (def: string, props: unknown) => {
    const fits = catalog().screens.get(def)?.props.safeParse(props)
    return fits?.success && screenHere(def) ? { props: fits.data } : SCREEN_REFUSED
  }
  const actions: ScreenActions = {
    openScreenId: (def, props) => {
      const fits = fitting(def, props)
      if (fits === SCREEN_REFUSED) return SCREEN_REFUSED
      const before = getState().window
      const { win, id } = openScreen(before, catalog(), def, fits.props)
      commit({ window: withinLimits(win, catalog(), before) })
      return id
    },
    openScreen: (def, props) => actions.openScreenId(def, props) !== SCREEN_REFUSED,
    openTransientScreen: (def, props) => {
      const fits = fitting(def, props)
      return fits === SCREEN_REFUSED ? SCREEN_REFUSED : openTransient(def, fits.props).id
    },
    openTransientStage: () => {
      const def = stagesDefOf(catalog())
      if (def !== NO_SCREEN_DEF && !screenHere(def)) return NO_STAGE
      const { win, id } = openTransient(def, {})
      return currentStageOf(win.screens.find(s => s.id === id) ?? {})
    },
    keepTransientScreen: at => {
      const screen = screenAt(getState().window, at)
      if (screen?.transient) withWindow(win => markedTransient(win, catalog(), screen.id, false))
    },
    closeTransientScreen: at => {
      const screen = screenAt(getState().window, at)
      if (!screen?.transient) return
      withWindow(win => closeScreen(win, catalog(), screen.id))
      actions.keepTransientScreen(screen.id)
    },
    showScreen: def => {
      const id = latestScreenOf(getState().window, def)
      if (id === null) return false
      actions.makeScreenCurrent(id)
      return true
    },
    showBookStage: (bookId, page) => {
      const book = openableBookMetaIn(getState(), bookId)
      if (!book) return NO_STAGE
      const { win, stage } = shownBook(getState().window, catalog(), book)
      withWindow(() => win)
      if (page !== undefined && findReference(book, page)) actions.openReference(stage, page)
      else if (page !== undefined) actions.openPage(stage, page)
      return stage
    },
    showOutsidePageStage: id => {
      const { pages, folders, window } = getState()
      const page = outsidePageMetaIn({ pages, folders }, id)
      if (!page) return NO_STAGE
      const { win, stage } = shownOutsidePage(window, catalog(), page)
      withWindow(() => win)
      return stage
    },
    openOutsidePage: (stage, id) => {
      const { pages, folders } = getState()
      const page = outsidePageMetaIn({ pages, folders }, id)
      if (!page || !inWindow(stage)) return NO_STAGE
      withWindow(win =>
        makeCurrent(
          mapScreenOfStage(win, stage, ws =>
            mapStage(focus(ws, stage), stage, s => openOutsidePage(catalog(), s, page)),
          ),
          screenOfStage(win, stage)?.id ?? "",
        ),
      )
      return stage
    },
    showOutsideBinderStage: (id, page) => {
      const { pages, folders, window } = getState()
      const binder = outsideBinderMetaIn({ pages, folders }, id)
      if (!binder) return NO_STAGE
      const { win, stage } = shownOutsideBinder(window, catalog(), binder, page)
      withWindow(() => win)
      return stage
    },
    openOutsideBinder: (stage, id, page) => {
      const { pages, folders } = getState()
      const binder = outsideBinderMetaIn({ pages, folders }, id)
      if (!binder || !inWindow(stage)) return NO_STAGE
      withWindow(win =>
        makeCurrent(
          mapScreenOfStage(win, stage, ws =>
            mapStage(focus(ws, stage), stage, s => openOutsideBinder(catalog(), s, binder, page)),
          ),
          screenOfStage(win, stage)?.id ?? "",
        ),
      )
      return stage
    },
    openToStage: (to, stage) => {
      if (to.to === "binder")
        return stage === NO_STAGE
          ? actions.showOutsideBinderStage(to.binder, to.page)
          : actions.openOutsideBinder(stage, to.binder, to.page)
      if (to.to === "page")
        return stage === NO_STAGE ? actions.showOutsidePageStage(to.page) : actions.openOutsidePage(stage, to.page)
      const at = stage === NO_STAGE ? actions.showBookStage(to.book, to.page) : stage
      if (at === NO_STAGE) return NO_STAGE
      if (stage !== NO_STAGE) {
        actions.openBook(at, to.book)
        if (to.page !== undefined) actions.openPage(at, to.page)
      }
      if (to.binder !== undefined) actions.openBinder(at, to.binder)
      if (to.reference !== undefined) actions.openReference(at, to.reference)
      return at
    },
    showBook: (bookId, page) => actions.showBookStage(bookId, page) !== NO_STAGE,
    setScreenProps: (at, props) => {
      const screen = screenAt(getState().window, at)
      const fits = screen && catalog().screens.get(screen.def)?.props.safeParse(props)
      if (!screen || !fits?.success) return false
      withWindow(win => withScreenProps(win, screen.id, fits.data))
      return true
    },
    makeScreenCurrent: id => withWindow(win => makeCurrent(win, id)),
    setScreenArrangement: (def, value) =>
      withWindow(win => withinLimits(setArrangement(win, catalog(), def, value), catalog())),
    replaceHistory: () => setState({ historyReplaces: getState().historyReplaces + 1 }),
    closeScreen: at => {
      const screen = screenAt(getState().window, at)
      if (screen) withWindow(win => closeScreen(win, catalog(), screen.id))
    },
    showStage: id =>
      withWindow(win =>
        makeCurrent(
          mapScreenOfStage(win, id, ws => focus(ws, id)),
          screenOfStage(win, id)?.id ?? "",
        ),
      ),
    // 無いステージ（閉じたステージなど）への分割は、カレントへの分割にしない
    setNarrowForStages: narrowForStages => setState({ narrowForStages }),
    splitStage: stage => {
      if (getState().narrowForStages) return NO_STAGE
      let added = NO_STAGE
      withWindow(win => {
        const ws = screenOfStage(win, stage)?.stages
        if (!ws) return win
        const focused = focus(ws, stage)
        if (focused.stages.length >= MAX_STAGES) return mapScreenOfStage(win, stage, () => focused)
        const { win: issued, id } = issueStage(win)
        added = id
        return mapScreenOfStage(issued, stage, () => split(focused, id))
      })
      return added
    },
    split: stage => {
      actions.splitStage(stage)
    },
    unsplit: stage => withStageScreen(stage, ws => unsplit(focus(ws, stage))),
    moveDivider: (x, width) => withWorkspace(ws => moveDivider(ws, x, width)),
    evenDivider: () => withWorkspace(evenDivider),
    closeStage: id => withStageScreen(id, ws => close(ws, id)),
    focusStage: id => withStageScreen(id, ws => focus(ws, id)),
    openBook: (stage, bookId) => {
      const book = openableBookMetaIn(getState(), bookId)
      // ブックを開くと、そのブックスクリーンをカレントスクリーンにする
      if (book && inWindow(stage))
        withWindow(win =>
          makeCurrent(
            mapScreenOfStage(win, stage, ws => mapStage(focus(ws, stage), stage, s => openBook(catalog(), s, book))),
            screenOfStage(win, stage)?.id ?? "",
          ),
        )
    },
    openPage: (stage, page) => {
      const { window, pages, folders } = getState()
      const opened = stageIn(window, stage)?.opened
      const at = openedEntry(opened)
      // ブックの外のバインダを開いたステージでは、そのバインダの中のページへ替える
      if (at?.kind === "binder") {
        const binder = outsideBinderMetaIn({ pages, folders }, at.id)
        if (binder?.lineup.some(p => p.id === page)) actions.openOutsideBinder(stage, binder.id, page)
        return
      }
      // ブックの外のページ 1 枚を開いたステージでは、そのページを名指せば印刷プレビューを閉じる
      if (at?.kind === "page") {
        if (at.id === page) actions.closePrintPreview(stage)
        return
      }
      const book = openedBookMeta({ pages, folders }, opened)
      // ページを開くと、そのブックスクリーンをカレントスクリーンにする
      if (book && inWindow(stage))
        withWindow(win =>
          makeCurrent(
            mapScreenOfStage(win, stage, ws => showPage(catalog(), focus(ws, stage), stage, book, page)),
            screenOfStage(win, stage)?.id ?? "",
          ),
        )
    },
    openReference: (stage, reference, chosen) => {
      const book = openedBookMeta(getState(), stageIn(getState().window, stage)?.opened)
      // 参照エントリを開くと、そのブックスクリーンをカレントスクリーンにする
      if (book && inWindow(stage))
        withWindow(win =>
          makeCurrent(
            mapScreenOfStage(win, stage, ws =>
              showReference(getState(), focus(ws, stage), stage, book, reference, chosen),
            ),
            screenOfStage(win, stage)?.id ?? "",
          ),
        )
    },
    openBinder: (stage, binder) => {
      const book = openedBookMeta(getState(), stageIn(getState().window, stage)?.opened)
      // バインダを開くと、そのブックスクリーンをカレントスクリーンにする
      if (book && inWindow(stage))
        withWindow(win =>
          makeCurrent(
            mapScreenOfStage(win, stage, ws => showBinder(catalog(), focus(ws, stage), stage, book, binder)),
            screenOfStage(win, stage)?.id ?? "",
          ),
        )
    },
    openPageById: (stage, page) => {
      const at = openablePageMeta(getState(), page)
      if (!at) return
      const { kind, id } = at.outermost
      if (openedEntry(stageIn(getState().window, stage)?.opened)?.id === id) actions.openPage(stage, page)
      else
        actions.openToStage(
          kind === "book"
            ? { to: "book", book: id, page }
            : kind === "binder"
              ? { to: "binder", binder: id, page }
              : { to: "page", page },
          stage,
        )
    },
    resizeStage: (id, view) => withStage(id, s => resize(s, view)),
    setStageArea: (id, area, origin) => withStage(id, s => setArea(s, area, origin)),
    setStageStart: (id, start) => withStage(id, s => setStart(s, start)),
    panStageBy: (id, dx, dy) => withStage(id, s => panBy(s, dx, dy)),
    zoomStage: (id, zoom, at) => withStage(id, s => zoomTo(s, zoom, at)),
    resetStageView: id => withStage(id, resetView),
    openPrintPreview: (id, range) => withStage(id, s => openPrintPreview(s, range)),
    closePrintPreview: id => withStage(id, closePrintPreview),
    setPrintRange: (id, range) => withStage(id, s => setPrintRange(s, range)),
    startBackground: id => withStage(id, s => startBackground(catalog(), s)),
    endBackground: id => withStage(id, endBackground),
    requestPrint: () => setState({ printRequests: getState().printRequests + 1 }),
    requestBack: () => {
      if (getState().canGoBack) setState({ backRequests: getState().backRequests + 1 })
    },
    setPreviewArea: (id, area) => withStage(id, s => setPreviewArea(s, area)),
    setReferenceArea: (id, area) => withStage(id, s => setReferenceArea(s, area)),
    setTool: (at, tool) => withWindow(win => setToolAt(catalog(), { ...getState(), window: win }, at, tool)),
    // ビジターの窓では置こうとしない（置けないので）
    togglePlacing: (id, item, props) => {
      if (visitorWindow) return
      withWindow(win => mapBookScreenOfStage(win, id, s => togglePlacing(catalog(), s, id, item, props)))
    },
    stopPlacing: id => withStage(id, s => stopPlacing(s)),
    select: (id, ids) => withStage(id, s => select(s, ids)),
    setEditing: (id, editing) => withStage(id, s => setEditing(s, editing)),
    previewEditing: (id, draft) => withStage(id, s => previewEditing(s, draft)),
    // 右プレスメニューを開けたら、右クリックのメニューを閉じる（同時に開かない）
    openPicker: (id, at) => {
      const place = placeOpenedFrom(id)
      const picker =
        place && pickerOpenedAt(catalog(), getState(), place, at, pickerButtonShown(deps.defs(), getState()))
      if (picker) commit({ picker, ...(getState().contextMenu ? { contextMenu: null } : {}) })
    },
    closePicker: () => {
      if (getState().picker) setState({ picker: null })
    },
  }
  return actions
}
