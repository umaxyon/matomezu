// 右の下のワークルームの枠: 選んでいるワークルームの参加者の鳥・名前・matomezu の更新（起動し直さないと会話に入らないときだけ。（？）に直し方）・
// 管理者の王冠（管理者なら金、ほかは薄い灰色。押すと管理者にする）と、情報（最終アクセス・ブランチ（あれば）・モデル・環境・インターフェース（あれば））。
// 情報の列の右下に、セッション名の設定・ノートを直して会話を空にするよう AI に頼むアイコン（確かめのダイアログを開く）と退室のアイコン。情報の列の右には、スロット workroom-columns に置かれたウィジェットの列が並ぶ。
// 空室なら、名前と（空室）と、管理者の部屋なら王冠と、部屋を削除するアイコン。ワークルームのほかの種類を選んでいれば、スロット picked-detail のその種類の物が枠の中を描く
import { useContext } from "react"
import { KindSlot, Slot, useActions, useAllowedOn, useMessages, useT } from "../../../plugin-api/ui"
import {
  aiUiText,
  modelText,
  NO_AI_UI,
  NO_BRANCH,
  NO_MODEL,
  NO_OCCUPANT,
  NOT_CALLED,
  type WorkroomRow,
} from "../../base"
import {
  CrownIcon,
  Elapsed,
  EmojiText,
  IconButton,
  OneLineText,
  Panel,
  Tip,
  TrashIcon,
  useAnchorsScroll,
  useLandmarkRef,
} from "../../base/ui"
import {
  ADMIN_SET_DIALOG,
  type Picked,
  REFRESH_ASK_DIALOG,
  SESSION_NAME_DIALOG,
  WORKROOM_LEAVE_DIALOG,
} from "../control-center"
import { ClearIcon, LeaveIcon, SessionNameIcon } from "../icons"
import { kit } from "../kit"
import { Bird, BirdBalloon } from "../participants/Bird"
import { lastAccessOf } from "../participants/rows"
import { Disclosure } from "../screen/compact"
import { PICKED_DETAIL, WORKROOM_COLUMNS } from "../slots"
import text from "../text.module.css"
import { WORKROOM_BUTTONS_LANDMARK } from "../usage-tour"
import styles from "./WorkroomView.module.css"

// frameRef は枠に付ける ref（ランドマークと準備。WorkroomFooter）
export function WorkroomView({
  row,
  detail,
  frameRef,
}: {
  row: WorkroomRow | undefined
  detail: Picked | undefined
  frameRef?: (el: HTMLElement | null) => void
}) {
  const t = useMessages(kit)
  const disclosure = useContext(Disclosure)
  if (disclosure && !row && !detail) {
    return (
      <Panel className={styles.room} data-workroom-panel ref={frameRef}>
        <p className={text.note}>{t("Workroom information")}</p>
      </Panel>
    )
  }
  return (
    <Panel className={styles.room} data-workroom-panel ref={frameRef} data-single={!!disclosure}>
      {disclosure && (
        <button
          type="button"
          className={styles.summary}
          aria-expanded={disclosure.expanded}
          onClick={disclosure.toggle}
        >
          {detail ? (
            <KindSlot name={PICKED_DETAIL} kind={detail.kind} props={{ id: detail.id, summary: true }} />
          ) : row ? (
            <>
              <Bird row={row} />
              <EmojiText text={row.room.name} />
              {row.admin && <CrownIcon />}
            </>
          ) : (
            t("Workroom information")
          )}
          <span className={styles.arrow}>{disclosure.expanded ? "⌄" : "⌃"}</span>
        </button>
      )}
      {(!disclosure || disclosure.expanded) &&
        (detail ? (
          <KindSlot name={PICKED_DETAIL} kind={detail.kind} props={{ id: detail.id, summary: false }} />
        ) : row && row.state === "unknown" ? (
          <Unknown row={row} />
        ) : row && row.state === "empty" ? (
          <Empty row={row} />
        ) : row ? (
          <Occupied row={row} />
        ) : (
          <p className={text.note}>{t("Workroom information")}</p>
        ))}
    </Panel>
  )
}

// 空室: 名前と（空室）と、管理者の部屋なら金の王冠（押すと管理者を置かないようにするか確かめる）、右下に「部屋を削除する」のボタン（ごみ箱のアイコン。ダイアログは削除だけを選べる）
function Empty({ row }: { row: WorkroomRow }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const canRemove = useAllowedOn("@matomezu/base:workroom-remove", {}, { record: row.room.id }).ok
  return (
    <div className={styles.empty}>
      <div className={styles.emptyHead}>
        <p className={text.note}>
          <EmojiText text={row.room.name} />
          {t("(empty)")}
        </p>
        {row.admin ? <CrownButton row={row} /> : null}
      </div>
      <span className={styles.leave}>
        <SessionNameButton workroom={row.room.id} />
        <Tip text={t("Delete the room")} side="above">
          <IconButton
            className={styles.leaveButton}
            label={t("Delete the room")}
            title={undefined}
            disabled={!canRemove}
            onClick={() => openDialog(WORKROOM_LEAVE_DIALOG.id, { workroom: row.room.id })}
          >
            <TrashIcon />
          </IconButton>
        </Tip>
      </span>
    </div>
  )
}

// 様子の分からない部屋（ビジターの窓）: 名前と、管理者なら金の王冠（押せない）と、スロット workroom-columns の列だけ（鳥・情報・ボタンは出さない）
function Unknown({ row }: { row: WorkroomRow }) {
  const t = useMessages(kit)
  return (
    <div className={styles.body} ref={useAnchorsScroll(kit.name("workroom-body"))}>
      <div className={styles.info}>
        <div className={styles.head}>
          <span className={styles.name}>
            <EmojiText text={row.room.name} />
          </span>
          {row.admin ? (
            <span className={styles.crownMark} role="img" aria-label={t("Administrator")}>
              <CrownIcon />
            </span>
          ) : null}
        </div>
      </div>
      <Slot name={WORKROOM_COLUMNS} props={{ workroom: row.room.id }} />
    </div>
  )
}

// 管理者の王冠: 管理者なら金、ほかは薄い灰色。押すと、管理者にするか（管理者なら、置かないようにするか）を確かめる
function CrownButton({ row }: { row: WorkroomRow }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const canAdmin = useAllowedOn("@matomezu/base:admin-set", { workroom: row.room.id }).ok
  return (
    <Tip text={row.admin ? t("Have no administrator") : t("Make administrator")}>
      <button
        type="button"
        className={styles.crown}
        aria-label={t("Administrator")}
        aria-pressed={row.admin}
        disabled={!canAdmin}
        onClick={() => openDialog(ADMIN_SET_DIALOG.id, { workroom: row.room.id })}
      >
        <CrownIcon />
      </button>
    </Tip>
  )
}

function Occupied({ row }: { row: WorkroomRow }) {
  const t = useMessages(kit)
  const buttonsLandmark = useLandmarkRef<HTMLSpanElement>(WORKROOM_BUTTONS_LANDMARK.id)
  const participant = row.participant
  const access = lastAccessOf(row)
  return (
    <div className={styles.body} ref={useAnchorsScroll(kit.name("workroom-body"))}>
      <div className={styles.info}>
        <div className={styles.head}>
          <BirdBalloon row={row}>
            <Bird row={row} />
          </BirdBalloon>
          <OneLineText className={styles.name} text={row.room.name} />
          <PendingUpdate pending={row.pendingUpdate} />
          <CrownButton row={row} />
        </div>
        <dl className={styles.facts}>
          <dt>{t("Last access:")}</dt>
          <dd>
            {access === "called" && row.calledAt !== NOT_CALLED ? (
              <Elapsed at={row.calledAt} />
            ) : access === "preparing" ? (
              t("Preparing")
            ) : (
              t("None")
            )}
          </dd>
          {/* ブランチは git を使っている参加者だけが持つ（git は必須でない）。無ければ行ごと出さない */}
          {row.branch !== NO_BRANCH ? (
            <>
              <dt>{t("Branch:")}</dt>
              <LongFact text={row.branch} />
            </>
          ) : null}
          <dt>{t("Model:")}</dt>
          <LongFact text={row.model !== NO_MODEL ? modelText(row.model, row.effort) : ""} />
          <dt>{t("Environment:")}</dt>
          <dd>{participant !== NO_OCCUPANT ? participant.env : ""}</dd>
          <AiUiFact aiUi={row.aiUi} />
        </dl>
        <span className={styles.leave} ref={buttonsLandmark}>
          <SessionNameButton workroom={row.room.id} />
          {participant !== NO_OCCUPANT ? (
            <>
              <RefreshAskButton workroom={row.room.id} participant={participant.id} />
              <LeaveButton workroom={row.room.id} participant={participant.id} />
            </>
          ) : (
            <LeaveIconButton workroom={row.room.id} enabled={false} />
          )}
        </span>
      </div>
      <Slot name={WORKROOM_COLUMNS} props={{ workroom: row.room.id }} />
    </div>
  )
}

// 参加者 participant をワークルーム workroom から退室させるボタン（外せるときだけ押せる）
function LeaveButton({ workroom, participant }: { workroom: string; participant: string }) {
  const canLeave = useAllowedOn("@matomezu/base:participant-remove", {}, { record: participant }).ok
  return <LeaveIconButton workroom={workroom} enabled={canLeave} />
}

function LeaveIconButton({ workroom, enabled }: { workroom: string; enabled: boolean }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  return (
    <Tip text={t("Leave the workroom")} side="above">
      <IconButton
        className={styles.leaveButton}
        label={t("Leave")}
        title={undefined}
        disabled={!enabled}
        onClick={() => openDialog(WORKROOM_LEAVE_DIALOG.id, { workroom })}
      >
        <LeaveIcon />
      </IconButton>
    </Tip>
  )
}

function SessionNameButton({ workroom }: { workroom: string }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const allowed = useAllowedOn("@matomezu/base:workroom-update", {}, { record: workroom }).ok
  return (
    <Tip text={t("Session name")} side="above">
      <IconButton
        className={styles.leaveButton}
        label={t("Session name")}
        title={undefined}
        disabled={!allowed}
        onClick={() => openDialog(SESSION_NAME_DIALOG.id, { workroom })}
      >
        <SessionNameIcon />
      </IconButton>
    </Tip>
  )
}

// ワークルーム workroom の参加者 participant に、ノートを直してコンテキストを減らすよう頼むボタン（確かめのダイアログを開く。送れるかはダイアログの送るが決める）。
// 題は吹き出しの幅に入らないので、文言の改行で 2 行に分ける
function RefreshAskButton({ workroom, participant }: { workroom: string; participant: string }) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  return (
    <Tip text={t("Send the instruction to reduce the context")} side="above">
      <IconButton
        className={styles.leaveButton}
        label={t("Reduce the context")}
        title={undefined}
        onClick={() => openDialog(REFRESH_ASK_DIALOG.id, { workroom, participant })}
      >
        <ClearIcon />
      </IconButton>
    </Tip>
  )
}

// 長さを決められない事柄（ブランチ・モデル）。枠の高さは決まっているので行を増やさず、収まらなければ … で切り、乗せると全部を出す
function LongFact({ text }: { text: string }) {
  return (
    <dd>
      <OneLineText as="div" text={text} title={text} />
    </dd>
  )
}

// AI の UI の行（分からなければ、ブランチと同じに行ごと出さない）
function AiUiFact({ aiUi }: { aiUi: string | typeof NO_AI_UI }) {
  const t = useMessages(kit)
  const tt = useT()
  if (aiUi === NO_AI_UI) return null
  return (
    <>
      <dt>{t("Interface:")}</dt>
      <dd>{aiUiText(aiUi, tt)}</dd>
    </>
  )
}

// PendingUpdate は、参加者の会話が起動し直さないと matomezu の更新が入らないときに王冠の左に出す上向きの矢印（金色と元の色を行き来する。ほかは出さない）
function PendingUpdate({ pending }: { pending: WorkroomRow["pendingUpdate"] }) {
  const t = useMessages(kit)
  if (pending === "none") return null
  const text = t("matomezu update, AI session restart needed")
  return (
    <Tip text={text}>
      <span className={styles.pendingUpdate} role="img" aria-label={text.replace("\n", " ")}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
        </svg>
      </span>
    </Tip>
  )
}
