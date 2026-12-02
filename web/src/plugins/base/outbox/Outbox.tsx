// 送信トレイ（ウィジェット outbox。左サイドパネルのタブ。開く側が渡したステージで開いているブック）: 伝言とマークを、ページごとに、付けた時点の新しい順に並べる（並べ方は rows.ts）。
// 行の出し方は種類が答える（定義の listed。listed.ts）: 左に種類の絵（スロット annotation-icon のウィジェット）、文（無ければ付けた物の名前。吹き出しと同じ字数まで）、付けた時刻。
// AI が読んだ物は薄くして「既読」。行を押すと（左サイドパネルは閉じず）、ほかのページならそのページを開いてから、倍率そのままで付けた物を真ん中に見せ、
// 種類が答えたコマンドがあれば行う（伝言なら、そばのスタンドで開く）。「取消」は確かめてから、種類が答えたアクションで消す

import { useMemo } from "react"
import type { AiAnnotation, Annotation } from "../../../core/annotation"
import type { ActionId } from "../../../core/catalog"
import { NO_STAGE, NOTHING_OPENED, shownPageId } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { NO_KIND_VIEW, useKindView } from "../../../ui/Slot"
import { type PageActionId, useActions, useAllowed, useCoreCatalog, useStage } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useAnchorName } from "../label/anchor-name"
import { useRevealHere } from "../stand/reveal-request"
import { OneLineText } from "../text/OneLineText"
import { clampChars } from "../text/text"
import { lastAnchor } from "../utils/anchors"
import { useOpenedAnnotations, usePerformOrToast } from "../utils/annotation-hooks"
import rows from "../utils/PanelRows.module.css"
import { shownTime } from "../utils/shown-time"
import { useOpenedPages } from "../utils/useOpenedPages"
import { Withdraw } from "../utils/Withdraw"
import { listedOf } from "./listed"
import styles from "./Outbox.module.css"
import { listedPages } from "./rows"
import { ANNOTATION_ICON } from "./slots"

const ROW_CHARS = 20 // 行に出す、文の始めの字数

export function Outbox() {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const opened = useOpenedPages()
  const annotations = useOpenedAnnotations()
  const pages = useMemo(() => listedPages(catalog, opened, annotations), [catalog, opened, annotations])
  if (pages.length === 0) return <p className={rows.empty}>{t("No notes")}</p>
  const now = new Date()
  return (
    <div className={rows.list}>
      {pages.map(p => (
        <section key={p.page} aria-label={p.title}>
          <h3 className={styles.page}>{p.title}</h3>
          <ul className={rows.rows}>
            {p.rows.map(a => (
              <Row key={a.id} annotation={a} now={now} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function Row({ annotation: a, now }: { annotation: AiAnnotation; now: Date }) {
  const t = useMessages(kit)
  const go = useGo()
  const run = usePerformOrToast(kit.message("Could not withdraw"))
  const catalog = useCoreCatalog()
  const name = useAnchorName(lastAnchor(a.anchors), a.page ?? undefined)
  const listed = listedOf(catalog, a)
  const at = listed?.def.addedAt(listed.props as never) ?? null
  const text = clampChars(listed?.def.text?.(listed.props as never) ?? name, ROW_CHARS)
  const withdraw = listed?.def.withdraw
  return (
    <li className={rows.row} data-read={!a.awaits}>
      <button type="button" className={rows.open} onClick={() => go(a, listed?.def.open)}>
        <Icon annotation={a} />
        <OneLineText className={rows.text} text={text} />
        {!a.awaits && <span className={styles.read}>{t("Read")}</span>}
        {at && <time className={rows.time}>{shownTime(at, now)}</time>}
      </button>
      {withdraw && (
        <RowWithdraw
          name={text}
          action={withdraw.action}
          page={a.page}
          // 取消のアクションの id は、種類の定義（listed.ts）が文字列で答えるので、型で言えない
          onWithdraw={() => run(withdraw.action as PageActionId, withdraw.args(a.id) as never, a.page)}
        />
      )}
    </li>
  )
}

// 行の取消: 取消のアクションを、その物の付いているページで行えなければ（認可ステップが止めたなど）、押せなくする
function RowWithdraw({
  name,
  action,
  page,
  onWithdraw,
}: {
  name: string
  action: string
  page: string
  onWithdraw: () => void
}) {
  const allowed = useAllowed(action as ActionId, { page })
  // ビジターの窓では取り消せないので、ボタンを出さない
  if (!allowed.ok && allowed.hidden) return null
  return <Withdraw name={name} allowed={allowed.ok} onWithdraw={onWithdraw} />
}

// 行の左の絵: 種類ごとに、スロット annotation-icon に置いたウィジェットのうち、その種類の物が描く（無ければ点）
function Icon({ annotation: a }: { annotation: Annotation }) {
  const View = useKindView(ANNOTATION_ICON, a.annotation)
  return (
    <span className={styles.icon}>
      {View === NO_KIND_VIEW ? <span className={styles.dot} /> : <View annotation={a} />}
    </span>
  )
}

// 行を押したときの動き: ほかのページならそのページを開いてから、付けた物を倍率そのままで見せ（ほかのページを開いたあとは、描かれるのを待つ）、
// 種類がコマンド open を答えていれば、そのステージで行う
function useGo(): (a: AiAnnotation, open: string | undefined) => void {
  const stage = useStage()
  const opened = stage === NO_STAGE ? NOTHING_OPENED : stage.opened
  const { openPage, command } = useActions()
  const reveal = useRevealHere()
  return (a, open) => {
    if (a.page && shownPageId(opened) !== a.page) openPage(a.page)
    reveal(a.anchors)
    if (open) (command as (id: string, args: unknown) => boolean)(open, { note: a.id, page: a.page })
  }
}
