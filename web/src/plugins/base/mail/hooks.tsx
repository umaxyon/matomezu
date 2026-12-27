// 郵便箱を読み、郵便箱のスクリーンを開け閉めし、郵便の行き先を開くフック

import { useCallback } from "react"
import { useShallow } from "zustand/react/shallow"
import type { MessageKey } from "../../../core/catalog"
import { readerOf, sourceOf } from "../../../core/record-source"
import { currentScreen, recentBookScreen } from "../../../core/window"
import type { OpenTo } from "../../../store/actions"
import { NO_STAGE } from "../../../store/dialogs"
import { useStageId } from "../../../ui/scope"
import { useScreenIdHere } from "../../../ui/screen-context"
import { useInstance, useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { PROBE_ARG, useAllowedOn, useCoreCatalog, useSettings, useUserSetting } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useAddedPluginTitle } from "../settings/hooks"
import { useShowSpotAt } from "../stand/show-place"
import { isBuiltinId } from "../utils/plugin-id"
import { openInUpperRow } from "../window/lower-row"
import { viewInsideOf } from "../window/views-inside"
import { usePutViewAway, usePutViewInside } from "../window/views-inside-hooks"
import { mailboxOf } from "."
import { type LetterProps, MAIL_VISITED } from "./actions"
import { cardTitle, type MailAttachment, MailAttachmentSchema, usedPlugins } from "./attachment"
import { awaitsUserReadsOf, inboxRowsOf } from "./awaits"
import { useSetBirdVisitAt } from "./bird-visit"
import { isOutboxTab, type MailboxTab, shownSection, unreadOf } from "./inbox"
import { isRecordPlace, type Mail, placeId } from "./mail"
import { OUTBOX_LETTER_KEEP } from "./outbox-letter"
import { openToOf, placeNow } from "./place"
import { MAILBOX_OPEN, MAILBOX_SCREEN } from "./screen"
import { MAILBOX_UNREAD, unreadChoiceOf } from "./unread-setting"

// 利用者の郵便箱（郵便のレコードを届いた順に並べた物）
export const useMailbox = (): readonly Mail[] => useMatomezuState(useShallow(s => mailboxOf(s.records)))

// 郵便箱を開くボタンの角に出す未読の数（利用者の設定 mailbox-unread の送り手で数える。AI と人の合計・AI から・人から）
export const useMailboxUnread = (): number => unreadOf(useMailbox(), unreadChoiceOf(useUserSetting(MAILBOX_UNREAD.id)))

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

// ステージ target に、郵便 mail の行き先（今の場所）を開く関数: そのステージを見せ（行き先のステージエントリがもう開いていても、ブックスクリーンをカレントスクリーンにする）、
// 行き先のステージエントリとページを開き、行き先の物を見せて鳥を連れてくる。行き先の無い郵便・行き先がレコードの郵便（RecordPlaceButton が開く）なら何もしない
export function useShowMailPlaceAt(): (target: string, mail: Mail) => void {
  const read = useReadState()
  const showSpotAt = useShowSpotAt()
  const bringBird = useSetBirdVisitAt()
  return useCallback(
    (target, mail) => {
      const to = placeNow(mail, read())
      if (!to || isRecordPlace(to)) return
      const ids = to.ids ?? []
      // 物を指さない郵便も、鳥を紙に連れてくる（行き先がもう出ていても、開いたと分かる）
      showSpotAt(target, to, () =>
        bringBird(target, { mail: mail.id, seq: ++visits, book: placeId(to), page: to.page ?? null, ids }),
      )
    },
    [read, showSpotAt, bringBird],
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
      const target = actions.openToStage(openToOf(to, read()), NO_STAGE)
      if (target === NO_STAGE) return
      showPlaceAt(target, mail)
      if (!mail.visitedAt) actions.perform(MAIL_VISITED.id, {}, { record: mail.id })
    },
    [actions, read, showPlaceAt],
  )
}

// ブック book またはその中のバインダ binder を、窓に出したそのブックのステージに開く関数（郵便が消えても答えを待つ物を、参加者リストの知らせから開くとき）
export function useShowBookInWindow(): (book: string, binder?: string) => void {
  const actions = useStoreActions()
  return useCallback(
    (book, binder) => void actions.openToStage({ to: "book", book, ...(binder ? { binder } : {}) }, NO_STAGE),
    [actions],
  )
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

// 郵便箱のスクリーンを開き、郵便を選ぶ（しおり・郵便の知らせ・回答待ちの催促）。
// 開くのは MAILBOX_OPEN（起点は useMailboxFrom）。起点のスクリーンが郵便箱の画面を中に描いていれば（定義の viewsInside）、それを出す値も入れる。
// 描いていなければ（郵便箱のスクリーンを新しく開く）、郵便箱の画面を中に出しているスクリーンを、定義の away の画面に替える
export function useMailboxScreen(): { show: (mail?: string) => void } {
  const catalog = useCoreCatalog()
  const actions = useStoreActions()
  const putInside = usePutViewInside(MAILBOX_SCREEN.id)
  const putAway = usePutViewAway(MAILBOX_SCREEN.id)
  const from = useMailboxFrom()
  const { at, def } = from
  const show = useCallback(
    (mail?: string) => {
      if (viewInsideOf(catalog, def, MAILBOX_SCREEN.id) === undefined) putAway()
      else putInside(def)
      actions.command(at, MAILBOX_OPEN.id, mail === undefined ? {} : { mail })
    },
    [actions, putInside, putAway, catalog, at, def],
  )
  return { show }
}

// 送信箱のレターを書けるか: 書くダイアログはレターを下書きに入れるか送るので、新しいレターを作れなければ開かない（［書く］・［返信］）
export const useOutboxLetterWritable = (): boolean =>
  useAllowedOn(OUTBOX_LETTER_KEEP.id, { title: PROBE_ARG, body: PROBE_ARG }).ok

// 書庫に置いた郵便添付の写し placed を開く関数。郵便箱を下の行に並べていれば、上の行に開く（行き先の［開く］と同じ）
export function useOpenPlacedCopy({ kind, id }: NonNullable<LetterProps["placed"]>): () => void {
  const here = useScreenIdHere()
  const read = useReadState()
  const actions = useStoreActions()
  return () => {
    const to: OpenTo =
      kind === "book"
        ? { to: "book", book: id }
        : kind === "binder"
          ? { to: "binder", binder: id }
          : { to: "page", page: id }
    if (here === undefined) actions.openToStage(to, NO_STAGE)
    else openInUpperRow(actions, () => read().window, here, to)
  }
}

// 添えられない訳の文（常駐の答えの reason）
const NOT_PACKED = {
  "no-entry": kit.message("It is not in the library"),
  type: kit.message("It has a page that cannot be sent by mail"),
  broken: kit.message("A page it draws from is missing"),
  unsure: kit.message("It has a page that cannot be read"),
  "too-large": kit.message("It is too large to send (up to 50MB)"),
} as const

// 書庫の物 entry を郵便添付にまとめてもらう関数。答えは札か、添えられない訳の文
export function usePackAttachment(): (
  entry: string,
) => Promise<{ attachment: MailAttachment } | { problem: MessageKey }> {
  const { packCarryFile } = useInstance()
  const addedTitle = useAddedPluginTitle()
  return async entry => {
    const failed = { problem: kit.message("Could not attach it") }
    const packed = await packCarryFile(entry).catch(() => undefined)
    if (!packed) return failed
    if (!packed.ok) return { problem: NOT_PACKED[packed.reason] }
    const card = MailAttachmentSchema.safeParse(packed.attachment).data
    if (!card) return failed
    const titles = usedPlugins(card.uses).flatMap(id => {
      const title = addedTitle(id)
      return title === undefined ? [] : [[id, cardTitle(title)] as const]
    })
    return { attachment: { ...card, ...(titles.length > 0 ? { pluginTitles: Object.fromEntries(titles) } : {}) } }
  }
}

// プラグインの id の並びを、名前を並べた文にする関数（この窓での名前、無ければ添えた人の画面での名前、無ければ id。ビルトインプラグインは matomezu）
export function usePluginNames(attachment: MailAttachment): (ids: readonly string[]) => string {
  const addedTitle = useAddedPluginTitle()
  const { lang } = useSettings()
  return ids => {
    const names = ids.map(id =>
      isBuiltinId(id) ? "matomezu" : (addedTitle(id) ?? attachment.pluginTitles?.[id] ?? id),
    )
    return new Intl.ListFormat(lang, { type: "unit" }).format(new Set(names))
  }
}
