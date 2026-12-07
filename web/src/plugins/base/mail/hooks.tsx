// 郵便箱を読み、郵便箱のスクリーンを開け閉めし、郵便の行き先を開くフック

import { useCallback } from "react"
import { useShallow } from "zustand/react/shallow"
import { readerOf, sourceOf } from "../../../core/record-source"
import { openedEntry } from "../../../core/stage"
import { currentScreen, recentBookScreen, shownScreens, stageIn } from "../../../core/window"
import { NO_STAGE } from "../../../store/dialogs"
import { useStageId } from "../../../ui/scope"
import { useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { useAllowedOn, useCoreCatalog } from "../../../ui/view-hooks"
import { useRequestReveal } from "../stand/reveal-request"
import { viewInsideOf } from "../window/views-inside"
import { usePutViewAway, usePutViewInside } from "../window/views-inside-hooks"
import { mailboxOf } from "."
import { MAIL_VISITED } from "./actions"
import { awaitsUserReadsOf, inboxRowsOf } from "./awaits"
import { useSetBirdVisitAt } from "./bird-visit"
import { isOutboxTab, type MailboxTab, shownSection } from "./inbox"
import { isRecordPlace, type Mail } from "./mail"
import { OUTBOX_LETTER_KEEP } from "./outbox-letter"
import { placeNow } from "./place"
import { MAILBOX_OPEN, MAILBOX_SCREEN, MAILBOX_SCREEN_CLOSE } from "./screen"

// 利用者の郵便箱（郵便のレコードを届いた順に並べた物）
export const useMailbox = (): readonly Mail[] => useMatomezuState(useShallow(s => mailboxOf(s.records)))

// 郵便箱の画面のタブ tab の受信トレイの行（inboxRowsOf。送信箱のタブなら無い）。答えを待つかが変われば（シートの状態など）並びも替わる
export function useInboxRows(tab: MailboxTab): readonly Mail[] {
  const catalog = useCoreCatalog()
  return useMatomezuState(
    useShallow(s =>
      isOutboxTab(tab)
        ? []
        : inboxRowsOf(
            catalog,
            readerOf(catalog, sourceOf(s.records), awaitsUserReadsOf(catalog)),
            mailboxOf(s.records),
            shownSection(catalog, tab.section),
          ),
    ),
  )
}

let visits = 0 // 行き先を開いた回の番号（bird-visit.tsx の seq）

// ステージ target に、郵便 mail の行き先（今の場所）を開く関数: そのステージを見せ（行き先のブックがもう開いていても、ブックスクリーンをカレントスクリーンにする）、
// ブックとページを開き、行き先の物を見せて鳥を連れてくる。行き先の無い郵便・行き先がレコードの郵便（RecordPlaceButton が開く）なら何もしない
export function useShowMailPlaceAt(): (target: string, mail: Mail) => void {
  const actions = useStoreActions()
  const read = useReadState()
  const reveal = useRequestReveal()
  const bringBird = useSetBirdVisitAt()
  return useCallback(
    (target, mail) => {
      const to = placeNow(mail, read())
      if (!to || isRecordPlace(to)) return
      actions.showStage(target)
      if (openedEntry(stageIn(read().window, target)?.opened)?.id !== to.book) actions.openBook(target, to.book)
      if (to.page) actions.openPage(target, to.page)
      const ids = to.ids ?? []
      // 見せるのは、物の在りかを読むので、そのページの中身が届いてから。物を指さない郵便は、鳥を紙に連れてくる（行き先がもう出ていても、開いたと分かる）
      actions.whenContentsHeld(target, () => {
        if (ids.length > 0) reveal(target, ids)
        bringBird(target, { mail: mail.id, seq: ++visits, book: to.book, page: to.page ?? null, ids })
      })
    },
    [actions, read, reveal, bringBird],
  )
}

// 郵便 mail の行き先を、窓に出したそのブックのステージに開いて見せる関数（郵便箱の画面の外から開くとき。行き先を見たと残す）。行き先の無い郵便・行き先がレコードの郵便なら何もしない
export function useShowMailPlaceInWindow(): (mail: Mail) => void {
  const actions = useStoreActions()
  const read = useReadState()
  const showPlaceAt = useShowMailPlaceAt()
  return useCallback(
    mail => {
      const to = placeNow(mail, read())
      if (!to || isRecordPlace(to)) return
      const target = actions.showBookStage(to.book)
      if (target === NO_STAGE) return
      showPlaceAt(target, mail)
      if (!mail.visitedAt) actions.perform(MAIL_VISITED.id, {}, { record: mail.id })
    },
    [actions, read, showPlaceAt],
  )
}

// ブック book の中のバインダ binder を、窓に出したそのブックのステージに開く関数（郵便が消えても答えを待つ物を、参加者リストの知らせから開くとき）
export function useShowBinderInWindow(): (book: string, binder: string) => void {
  const actions = useStoreActions()
  return useCallback((book, binder) => void actions.openToStage({ to: "book", book, binder }, NO_STAGE), [actions])
}

// 郵便箱を開く起点: 描いている場所のステージ here。ステージの外なら、カレントスクリーン current が郵便箱の画面を描いている（郵便箱のスクリーンか、
// 郵便箱の画面を中に描く inside）ならそのスクリーン、ほかは、いちばん最近カレントにしたブックスクリーンのカレントのステージ recent（無ければカレントスクリーン）
export function mailboxFromOf(
  here: string,
  current: { id: string; def: string },
  inside: boolean,
  recent: string,
): string {
  if (here !== NO_STAGE) return here
  if (inside || current.def === MAILBOX_SCREEN.id) return current.id
  return recent !== NO_STAGE ? recent : current.id
}

function useMailboxFrom(): { at: string; def: string } {
  const here = useStageId()
  const catalog = useCoreCatalog()
  const current = useMatomezuState(s => currentScreen(s.window))
  const recent = useMatomezuState(s => recentBookScreen(s.window)?.stages.current ?? NO_STAGE)
  const inside = viewInsideOf(catalog, current.def, MAILBOX_SCREEN.id) !== undefined
  return { at: mailboxFromOf(here, current, inside, recent), def: current.def }
}

// 郵便箱のスクリーンを開け閉めし、郵便を選んで開く（しおり・フッタの郵便箱のボタン・コントロールセンターの郵便箱のタイル）。open は、郵便箱のスクリーンが見えているか。
// 開くのは MAILBOX_OPEN（起点は useMailboxFrom）。起点のスクリーンが郵便箱の画面を中に描いていれば（定義の viewsInside）、それを出す値も入れる。
// 描いていなければ（郵便箱のスクリーンを新しく開く）、郵便箱の画面を中に出しているスクリーンを、定義の away の画面に替える
export function useMailboxScreen(): { open: boolean; toggle: () => void; show: (mail?: string) => void } {
  const catalog = useCoreCatalog()
  const actions = useStoreActions()
  const putInside = usePutViewInside(MAILBOX_SCREEN.id)
  const putAway = usePutViewAway(MAILBOX_SCREEN.id)
  const from = useMailboxFrom()
  const screen = useMatomezuState(s => {
    const opened = s.window.screens.find(x => x.def === MAILBOX_SCREEN.id)?.id
    return opened !== undefined && shownScreens(catalog, s.window).includes(opened) ? opened : undefined
  })
  const { at, def } = from
  const show = useCallback(
    (mail?: string) => {
      if (viewInsideOf(catalog, def, MAILBOX_SCREEN.id) === undefined) putAway()
      else putInside(def)
      actions.command(at, MAILBOX_OPEN.id, mail === undefined ? {} : { mail })
    },
    [actions, putInside, putAway, catalog, at, def],
  )
  const toggle = useCallback(() => {
    if (screen !== undefined) actions.command(screen, MAILBOX_SCREEN_CLOSE.id)
    else show()
  }, [actions, screen, show])
  return { open: screen !== undefined, toggle, show }
}

// 送信箱のレターを書けるか: 書くダイアログはレターを下書きに入れるか送るので、新しいレターを作れなければ開かない（［書く］・［返信］）
export const useOutboxLetterWritable = (): boolean => useAllowedOn(OUTBOX_LETTER_KEEP.id, { title: "", body: "" }).ok
