// 左の列のワークルーム/参加者の一覧。管理者の行は高く、頭に王冠。管理者の行（空室も）の名前の右に、管理者のブックを開くボタン（絵はワークルームのノートのページのタイプの物。クリックで「開く／分割で開く」、ダブルクリックで全画面）。空室の行は空の丸と（空室）、準備中は鳥を薄くして（準備中）。
// 名前の横に、承認待ちの吹き出しと、そのワークルームから届いた答えを待つ郵便の封筒を並べる。名前の下は、参加済みと空室ではスロット workroom-row-line に置かれたウィジェットが出す（今のタスクなど。空室かも渡す）。行を選ぶボタンは行の全体に敷き、
// その上に見た目を重ねる（スロットの物が自分のボタンを持てるように。見た目のうちボタンだけが押しを受け、ほかの所の押しは下の選ぶボタンへ通す）。
// 行のいちばん下に、参加者の会話の今のコンテキストの量を、行幅の細い棒と数（120k。k は千）で出す（利用者の設定の上限の 9 割以上で赤。量が分からなければ出さない）。
// 選ぶのは、選んでいる物（PICKED）の 1 つ。
// 並びの下に、AI を参加させる手順を開くボタンをいつも置く（呼べないビジターの窓には出さない）
import { useMemo, useRef, useState } from "react"
import type { PageTypeId } from "../../../plugin-api"
import { NO_STATE } from "../../../plugin-api"
import {
  Slot,
  useActions,
  useAllowedOn,
  useCommand,
  useMessages,
  usePluginState,
  useSetPluginState,
  useUiCatalog,
} from "../../../plugin-api/ui"
import { NO_ADMIN_BOOK, NO_CONTEXT_USE, NO_OCCUPANT, type WorkroomRow } from "../../base"
import {
  ActionButton,
  Band,
  CrownIcon,
  MailNotice,
  OneLineText,
  Panel,
  PendingBalloon,
  pageTypeIconOf,
  pickedRowProps,
  Tip,
  useAdminBook,
  useAnchorRef,
  useAnchorsScroll,
  useBookOpenChoice,
  useContextGauge,
  useLandmarkRef,
  useRowSlide,
  useWorkroomRows,
} from "../../base/ui"
import { PICKED, WORKROOM_PALETTE_DIALOG, WORKROOM_SUBJECT } from "../control-center"
import { kit } from "../kit"
import { WORKROOM_ROW_LINE } from "../slots"
import text from "../text.module.css"
import { PARTICIPANTS_LANDMARK } from "../usage-tour"
import { Bird, BirdBalloon } from "./Bird"
import styles from "./ParticipantListView.module.css"
import { orderHeld, orderRows, type RowDetail, rowDetail } from "./rows"
import { useSettledOrder } from "./useSettledOrder"

export function ParticipantListView({ peopleHidden }: { peopleHidden: boolean }) {
  const t = useMessages(kit)
  const landmark = useLandmarkRef<HTMLElement>(PARTICIPANTS_LANDMARK.id)
  // 組（管理者・作業中・空き・空室）ごとに、変化のあった順。行が途中の様子に入った直後は前の並びで待つ（useSettledOrder）。
  // 列に触れている間は、触れた時の並びで止める（押そうとした行が動かない）
  const ordered = useSettledOrder(orderRows(useWorkroomRows()))
  const [held, setHeld] = useState<readonly string[] | null>(null)
  const rows = held ? orderHeld(ordered, held) : ordered
  const hold = () => setHeld(h => h ?? ordered.map(r => r.room.id))
  const { register } = useRowSlide(rows.map(r => r.room.id))
  // 行には、動かす印と、ワークルームのアンカー（鳥ツールで押すと、伝言はそのワークルームに付く）を付ける。行ごとに同じ関数を返す
  const anchor = useAnchorRef()
  const slideRef = useRef(register)
  slideRef.current = register
  const rowRef = useMemo(() => {
    const refs = new Map<string, (el: HTMLLIElement | null) => void>()
    return (id: string) => {
      let r = refs.get(id)
      if (!r) {
        const anchored = anchor(id, { subject: WORKROOM_SUBJECT, id })
        r = el => {
          slideRef.current(id)(el)
          anchored(el)
        }
        refs.set(id, r)
      }
      return r
    }
  }, [anchor])
  const rowsScroll = useAnchorsScroll(kit.name("participant-rows")) // 行のアンカーの物を、並びのスクロールで見せる（並びは画面区画）
  const picked = usePluginState(kit, PICKED)
  const setPicked = useSetPluginState(kit, PICKED)
  const guide = useCommand("@matomezu/base:ai-join-guide-open")
  const isPicked = (kind: string, id: string) => picked !== NO_STATE && picked.kind === kind && picked.id === id
  const detailText = (d: RowDetail) => (d === "preparing" ? t("(preparing)") : null)
  return (
    <Panel inert={peopleHidden} className={styles.list} ref={landmark}>
      <Band>
        <h2 className={text.heading}>{t("Workrooms")}</h2>
      </Band>
      {rows.length === 0 ? (
        <p className={text.note}>{t(guide.shown ? "When an AI joins, it is listed here." : "No workrooms")}</p>
      ) : null}
      <ul ref={rowsScroll} className={styles.rows} onPointerEnter={hold} onPointerLeave={() => setHeld(null)}>
        {rows.map(row => {
          const kind = rowDetail(row)
          const detail = detailText(kind)
          return (
            <li
              key={row.room.id}
              ref={rowRef(row.room.id)}
              className={styles.row}
              data-selected={isPicked(WORKROOM_SUBJECT, row.room.id)}
              {...pickedRowProps(isPicked(WORKROOM_SUBJECT, row.room.id))}
              data-admin={row.admin}
              data-workroom={row.room.id}
            >
              <button
                type="button"
                className={styles.cover}
                aria-label={row.room.name}
                onClick={() => setPicked({ kind: WORKROOM_SUBJECT, id: row.room.id })}
              />
              <div className={styles.face}>
                {row.state === "unknown" ? null : (
                  <span className={styles.lead}>
                    {row.state === "empty" ? (
                      <Bird row={row} />
                    ) : (
                      <BirdBalloon row={row}>
                        <BirdButton row={row} />
                      </BirdBalloon>
                    )}
                  </span>
                )}
                <span className={styles.who}>
                  <span className={styles.nameLine}>
                    <OneLineText className={styles.name} text={row.room.name} />
                    {row.admin && row.state !== "unknown" ? <AdminBookMark /> : null}
                    {row.state === "unknown" && row.admin ? (
                      <span className={styles.crownMark} role="img" aria-label={t("Administrator")}>
                        <CrownIcon width={14} />
                      </span>
                    ) : null}
                    {row.participant === NO_OCCUPANT ? null : <PendingBalloon receiver={row.participant.id} />}
                    <MailNotice workroom={row.room.id} />
                  </span>
                  {detail ? <span className={styles.detail}>{detail}</span> : null}
                  {kind !== "preparing" ? (
                    <Slot
                      name={WORKROOM_ROW_LINE}
                      props={{ workroom: row.room.id, admin: row.admin, occupancy: kind.slot }}
                    />
                  ) : null}
                  <ContextGaugeView use={row.contextUse} />
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      {guide.shown ? (
        <div className={styles.addAi}>
          <ActionButton onClick={() => guide.run()}>{t("Add an AI")}</ActionButton>
        </div>
      ) : null}
    </Panel>
  )
}

// 鳥が描かれた行の鳥: 押すと鳥の配色を変えるダイアログを開く。変えられなければ押せず、押すと行を選ぶ
function BirdButton({ row }: { row: WorkroomRow }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const canChange = useAllowedOn("@matomezu/base:workroom-update", {}, { record: row.room.id }).ok
  return (
    <button
      type="button"
      className={styles.birdButton}
      aria-label={t("Change the bird palette of {name}", { name: row.room.name })}
      disabled={!canChange}
      onClick={() => openDialog(WORKROOM_PALETTE_DIALOG.id, { workroom: row.room.id })}
    >
      <Bird row={row} />
    </button>
  )
}

// ワークルームのノートのページのタイプ（管理者のブックを開くボタンの絵に、そのタイプのアイコンを使う）
const WORKROOM_NOTE_TYPE = "@matomezu/workroom-note:workroom-note" satisfies PageTypeId

// 管理者のブックを開くボタン（まだ無ければ出さない）
function AdminBookMark() {
  const book = useAdminBook()
  return book === NO_ADMIN_BOOK ? null : <AdminBookButton book={book} />
}

function AdminBookButton({ book }: { book: string }) {
  const t = useMessages(kit)
  const choice = useBookOpenChoice({ book })
  const ui = useUiCatalog()
  return (
    <>
      <Tip text={t("Administrator's book")}>
        <button
          type="button"
          className={styles.adminBook}
          aria-label={t("Administrator's book")}
          data-admin-book
          onClick={choice.onClick}
        >
          {pageTypeIconOf(ui, WORKROOM_NOTE_TYPE)}
        </button>
      </Tip>
      {choice.bubble}
    </>
  )
}

// 会話の今のコンテキストの量の、行幅の細い棒と数（量が分からなければ何も出さない）。上限は利用者の設定で選んだ物
function ContextGaugeView({ use }: { use: WorkroomRow["contextUse"] }) {
  const t = useMessages(kit)
  const gauge = useContextGauge(use)
  if (gauge === NO_CONTEXT_USE) return null
  return (
    <span className={styles.context} data-context-use data-near-full={gauge.nearFull}>
      <span className={styles.bar}>
        <span className={styles.fill} style={{ width: `${gauge.fill * 100}%` }} />
      </span>
      <span className={styles.amount}>{t("{n}k", { n: gauge.thousands })}</span>
    </span>
  )
}
