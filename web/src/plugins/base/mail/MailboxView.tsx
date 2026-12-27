// 郵便箱の画面（郵便箱のスクリーンと、コントロールセンターのコンテンツエリアが描く）: 左にタブ（質問・AI・人と送信箱）と［書く］と、選んだタブの一覧（受信トレイは全選択・消すボタン・届いた郵便の行、送信箱はレターの行。OutboxLetterView）、右に選んだ郵便かレター。
// 行は 2 行（未読の印・送り手の鳥・送り手・時刻と、題・種類の印〈スロット mail-mark〉）。行を押すと選んで見たことにする（mail-seen）。行の左のチェックボックスでチェックした郵便は、消すボタン（ゴミ箱の絵）から確かめてまとめて消す（同じアクションバルク）。消すボタンの左の全選択は、今の範囲の消せる郵便を全部チェックする（全部チェックしていれば全部外す）。
// 受信トレイは INBOX_ROWS 通ずつ出し、下の帯で新しい方・古い方の範囲へ送る（範囲はこの見た目だけが持ち、履歴に積まない。しおり・行の移動などで選んだ郵便が範囲の外なら、その範囲を出す）。
// チェックは見えている郵便にだけ付き、見えなくなったら外れる（タブか範囲を替えた・選んだ郵便の範囲へ移った・新しい郵便に押し出されたなど）。選んでいる郵便とタブはスクリーンの範囲のプラグイン状態（今のタブに無い・消えた郵便は、選んでいないのと同じ）。
// 右の郵便は、送り手の行（鳥か、人の送り手ならアバターと［返信］・送り手・時刻）・題・区切り・本文・コールアウト・スニペット・添えた画像と［保存］（種類の shown が答える）・ボタンの並び。ボタンの並びは中身のすぐ下に置き、本文が長くて見える所を越えるときは見える所の下の端に留める。
// 送り手の鳥は、送り手が今も参加しているときだけ出す。
// 行き先のボタンは、上下に並んでいるブックスクリーンのカレントのステージを起点に「開く／分割で開く／左に開く／右に開く」、並んでいなければ「開く」1 つ（ブックを窓に出す）。開いても閉じない

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { enumValuesOf } from "../../../core/enum"
import { useMessages, useT } from "../../../ui/i18n"
import { usePluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useMatomezuState } from "../../../ui/store-context"
import { useActions, useAllowedOnRecords, useCoreCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useParticipants, useWorkrooms } from "../participant/hooks"
import { useAnchorsScroll, useScreenRootRegionRef } from "../stand/anchor-context"
import { useRevealable } from "../stand/revealable"
import { IconButton } from "../utils/IconButton"
import { joinRefs } from "../utils/join-refs"
import { useSinglePane } from "../utils/useSinglePane"
import { MAIL_REMOVE, MAIL_SEEN } from "./actions"
import { mailSenderBird } from "./bookmark-display"
import { OUTBOX_LETTER_WRITE_DIALOG } from "./dialogs"
import { useInboxRows, useMailbox, useOutboxLetterWritable } from "./hooks"
import { CheckAll, RemoveChecked, Row, RowsList } from "./InboxList"
import {
  checkedOnRows,
  FIRST_SHOWN,
  INBOX_ROWS,
  type InboxShown,
  inboxFrom,
  isOutboxTab,
  type MailboxTab,
  OUTBOX_LETTER_TAB,
  shownBefore,
  shownRevealing,
  shownSection,
  unreadInSection,
} from "./inbox"
import { INBOX_SECTION } from "./inbox-section"
import own from "./Mail.module.css"
import styles from "./MailboxView.module.css"
import { MailReader } from "./MailReader"
import type { Mail } from "./mail"
import { OutboxLetterReader, OutboxLetterRows } from "./OutboxLetterView"
import { OUTBOX_LETTER } from "./outbox-letter"
import { MAILBOX_SCOPE, MAILBOX_SCREEN } from "./screen"
import { MAILBOX_PICKED, MAILBOX_REVEAL, MAILBOX_TAB } from "./states"
import { useMailTourRefs } from "./tour-refs"
import { WriteMailIcon } from "./WriteMailIcon"

const NEWER = (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M10 3 5 8l5 5" />
  </svg>
)
const OLDER = (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="m6 3 5 5-5 5" />
  </svg>
)

export function MailboxView({ className, onRead }: { className?: string; onRead?: () => void }) {
  const t = useMessages(kit)
  const titleOf = useT()
  // 郵便箱の画面を名乗る（コントロールセンターの中に描いても、囲んだ所は郵便箱のスクリーンの物）
  const screenRef = useScreenRootRegionRef(
    { kind: "screen", id: MAILBOX_SCREEN.id },
    { name: kit.name("mailbox-view") },
  )
  const catalog = useCoreCatalog()
  const mailbox = useMailbox()
  const tab = usePluginState(kit, MAILBOX_TAB)
  const outbox = isOutboxTab(tab)
  // 区分のタブ（機能台帳に入った順）と、その後ろの送信箱のタブ
  const tabs = [
    ...enumValuesOf(catalog, INBOX_SECTION.id).map(v => ({
      key: v.id,
      tab: { section: v.id },
      title: titleOf(v.title),
      count: unreadInSection(catalog, mailbox, v.id),
      on: !outbox && shownSection(catalog, tab.section) === v.id,
    })),
    { key: "outbox", tab: OUTBOX_LETTER_TAB, title: t("Mail outbox"), count: 0, on: outbox },
  ]
  const setTab = useSetPluginState(kit, MAILBOX_TAB)
  const pickedState = usePluginState(kit, MAILBOX_PICKED)
  const setPicked = useSetPluginState(kit, MAILBOX_PICKED)
  const { perform, openDialog } = useActions()
  const writable = useOutboxLetterWritable()
  const participants = useParticipants()
  const workrooms = useWorkrooms()
  const birdOf = (m: Mail) => mailSenderBird(m, participants, workrooms)
  const [checkedByUser, setCheckedByUser] = useState<ReadonlySet<string>>(new Set())
  // ツアーが見せる間だけチェックした様子にする郵便（利用者のチェックとは別に持ち、範囲が移っても外れない）
  const [checkedByTour, setCheckedByTour] = useState<string>()
  const [shown, setShown] = useState<InboxShown>(FIRST_SHOWN)
  const rows = useInboxRows(tab)
  // 使い方のツアー「郵便の読み方」のランドマーク（tour-refs.tsx）
  const tour = useMailTourRefs(
    rows,
    id => {
      setCheckedByTour(id)
      return () => setCheckedByTour(now => (now === id ? undefined : now))
    },
    id => setShown(now => shownBefore(id, now)),
  )
  const pane = useRef<HTMLElement>(null)
  const single = useSinglePane(pane)
  const [held, setHeld] = useState<"reader" | "list">()
  const hold = useRevealable({
    hold: el => {
      setHeld(el.closest("[data-mail-reader]") ? "reader" : "list")
      return () => setHeld(undefined)
    },
  })
  const scroll = useAnchorsScroll(kit.name("mailbox-reader"))
  const readerRef = useMemo(() => joinRefs<HTMLElement>(tour.opened, scroll), [tour.opened, scroll])
  const rootRef = useMemo(
    () =>
      joinRefs<HTMLElement>(screenRef, tour.whole, hold, el => {
        pane.current = el
      }),
    [screenRef, tour.whole, hold],
  )
  const from = inboxFrom(rows.length, shown.from)
  const reveal = usePluginState(kit, MAILBOX_REVEAL)
  const resetReveal = useResetPluginState(kit, MAILBOX_REVEAL)
  // 前の範囲が一瞬見えないように、描く前に移す
  useLayoutEffect(() => {
    if (reveal === NO_STATE) return
    setShown(now => shownRevealing(rows, reveal, now))
    setReturned(undefined) // 選んだままの郵便をしおりで開き直しても、本文を出す
    resetReveal()
  }, [reveal, resetReveal, rows])
  // 今のタブに無い・消えた郵便は、選んでいないのと同じ
  const picked = pickedState === NO_STATE ? undefined : rows.find(m => m.id === pickedState)
  // 一覧へ戻っても選択と範囲はそのまま。外から別の郵便が選ばれたら本文を出す。
  const [returned, setReturned] = useState<string>()
  if (returned !== undefined && pickedState !== returned) setReturned(undefined)
  const letter = useMatomezuState(
    s => outbox && pickedState !== NO_STATE && !!s.records[OUTBOX_LETTER.id]?.[pickedState],
  )
  const reading = held
    ? held === "reader"
    : pickedState !== NO_STATE && pickedState !== returned && (letter || !!picked)
  // 既に郵便箱を開いていても、しおりで郵便を選び直したら本文を前に出す。
  const showReader = useEffectEvent(() => onRead?.())
  useEffect(() => {
    if (pickedState !== NO_STATE) showReader()
  }, [pickedState])
  const pick = (m: Mail) => {
    setReturned(undefined)
    setPicked(m.id)
    if (!m.seenAt) perform(MAIL_SEEN.id, {}, { record: m.id })
  }
  // タブを押したら一覧を出す（前に選んだ郵便がそのタブに在っても、本文へは飛ばさない）
  const switchTab = (next: MailboxTab) => {
    setReturned(pickedState === NO_STATE ? undefined : pickedState)
    setTab(next)
    setShown(FIRST_SHOWN)
  }
  // 今の範囲に出す郵便と、そのうち消せる物（消せない物はチェックできない）
  const shownRows = rows.slice(from, from + INBOX_ROWS)
  const removable = useAllowedOnRecords(
    MAIL_REMOVE.id,
    {},
    shownRows.map(m => m.id),
  )
  // チェックは見えている郵便にだけ付く: どう範囲が替わっても、行が動いても、出さなくなった郵便のチェックは外す
  const kept = checkedOnRows(shownRows, checkedByUser)
  if (kept !== checkedByUser) setCheckedByUser(kept)
  const checked = checkedByTour === undefined ? kept : new Set([checkedByTour])
  const setChecked = (next: ReadonlySet<string>) => {
    setCheckedByTour(undefined)
    setCheckedByUser(next)
  }
  const toggleCheck = (id: string) => {
    const next = new Set(checked)
    if (!next.delete(id)) next.add(id)
    setChecked(next)
  }
  const now = new Date()
  return (
    <section
      ref={rootRef}
      data-single={single ? (reading ? "reader" : "list") : undefined}
      className={`${styles.pane} ${className ?? ""}`}
      aria-label={t("Mailbox")}
      data-key-scope={MAILBOX_SCOPE}
      tabIndex={-1}
    >
      <section inert={single && reading} className={styles.inbox} aria-label={outbox ? t("Mail outbox") : t("Inbox")}>
        <div className={styles.head}>
          <div ref={tour.tabs} className={styles.tabs} role="tablist">
            {tabs.map(({ key, tab: next, title, count, on }) => (
              <button
                key={key}
                ref={tour.tab(key, on)}
                type="button"
                role="tab"
                aria-selected={on}
                className={styles.tab}
                onClick={() => switchTab(next)}
              >
                {title}
                {count > 0 && <span className={styles.count}>{count}</span>}
              </button>
            ))}
          </div>
          <button
            ref={tour.write}
            type="button"
            className={own.write}
            disabled={!writable}
            onClick={() => openDialog(OUTBOX_LETTER_WRITE_DIALOG.id, {})}
          >
            <WriteMailIcon />
            {t("Write")}
          </button>
          {!outbox && (
            <>
              <CheckAll
                ids={shownRows.filter(m => removable.has(m.id)).map(m => m.id)}
                checked={checked}
                onChange={setChecked}
              />
              <RemoveChecked mails={shownRows.filter(m => checked.has(m.id))} onRemoved={() => setChecked(new Set())} />
            </>
          )}
        </div>
        {/* 一覧を包む箱（郵便が無くても描かれ、ツアーが指す） */}
        <div ref={tour.list} className={styles.list}>
          {outbox ? (
            <OutboxLetterRows onRead={() => setReturned(undefined)} />
          ) : rows.length === 0 ? (
            <p className={styles.empty}>{t("No mail")}</p>
          ) : (
            <RowsList>
              {shownRows.map(m => (
                <Row
                  key={m.id}
                  mail={m}
                  bird={birdOf(m)}
                  now={now}
                  picked={m.id === picked?.id}
                  removable={removable.has(m.id)}
                  checked={checked.has(m.id)}
                  onPick={() => pick(m)}
                  onCheck={() => toggleCheck(m.id)}
                />
              ))}
            </RowsList>
          )}
        </div>
        {!outbox && rows.length > INBOX_ROWS && (
          <div className={styles.range}>
            <IconButton
              small
              label={t("Newer mail")}
              disabled={from === 0}
              onClick={() => setShown({ from: from - INBOX_ROWS })}
            >
              {NEWER}
            </IconButton>
            <span>
              {t("{first}–{last} of {count}", {
                first: from + 1,
                last: Math.min(from + INBOX_ROWS, rows.length),
                count: rows.length,
              })}
            </span>
            <IconButton
              small
              label={t("Older mail")}
              disabled={from + INBOX_ROWS >= rows.length}
              onClick={() => setShown({ from: from + INBOX_ROWS })}
            >
              {OLDER}
            </IconButton>
          </div>
        )}
      </section>
      {single && reading && pickedState !== NO_STATE && (
        <div className={styles.back}>
          <ActionButton raised onClick={() => setReturned(pickedState)}>
            ‹ {outbox ? t("Mail outbox") : t("Inbox")}
          </ActionButton>
        </div>
      )}
      <section data-mail-reader inert={single && !reading} ref={readerRef} className={styles.reader}>
        {outbox ? <OutboxLetterReader /> : picked && <MailReader mail={picked} bird={birdOf(picked)} />}
      </section>
    </section>
  )
}
