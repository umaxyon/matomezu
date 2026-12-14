// 見せているツアーを描く: 指す物を抜いて重ねるモーダルに、スポットの吹き出し（Markdown の文・前へ・n / m・次へか終わる・×）を出す。
// スポットがブックの中の場所なら、次へ・前へで、ツアーのスクリーン（tour-screen.tsx）のステージに開いて見せる。指す物が今の画面に無ければ、吹き出しだけを真ん中に出す。
// 出している間、後ろの操作は止める（キーはツアーの範囲だけで引く。← → で前へ・次へ、Escape は × と同じで、どれもキーバインド）。× と Escape は「ツアーを終えますか？」と聞き、
// 開始前の場所に戻る（ツアーのスクリーンを閉じる）・ここに留まる（ツアーのスクリーンと、今のスポットのランドマークの準備を残す）で終え、やめれば続ける。最後のスポットの［終わる］は、開始前の場所に戻って終える
import { useCallback, useEffect, useRef, useState } from "react"
import { NO_STAGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { usePluginState, useResetPluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { boxAround, CutoutModal } from "../dialog-host/CutoutModal"
import type { WindowBox } from "../dialog-host/cutout-place"
import dialog from "../dialog-host/Dialog.module.css"
import { kit } from "../kit"
import { landmarkElement, presentLandmark } from "../landmark/landmarks"
import { CompactMarkdown } from "../markdown/CompactMarkdown"
import { anchorElementIn } from "../stand/anchor-find"
import { TOUR_SCOPE } from "./commands"
import { useReportTourEnd } from "./hooks"
import { isBookSpot, isLandmarkSpot, type TourSpot } from "./spot"
import { steppedBy, TOUR_RUN, type TourOutcome, type TourRun } from "./state"
import styles from "./Tour.module.css"
import { useLeaveTourScreen, useShowTourSpot, useShowTourView } from "./tour-screen"

// 「ツアーを終えますか？」の枠の幅（3 つのボタンを 1 行に並べる）
const END_WIDTH = 440

export function TourHost() {
  const run = usePluginState(kit, TOUR_RUN)
  return run ? <TourView run={run} /> : null
}

function TourView({ run }: { run: TourRun }) {
  const t = useMessages(kit)
  const update = useUpdatePluginState(kit, TOUR_RUN)
  const reset = useResetPluginState(kit, TOUR_RUN)
  const showSpot = useShowTourSpot()
  const showView = useShowTourView()
  const leave = useLeaveTourScreen()
  const reportEnd = useReportTourEnd()
  const asking = run.asking
  const setAsking = (now: boolean) => update(was => (was && was.key === run.key ? { ...was, asking: now } : was))
  // 見せているスポットを開いたツアーのスクリーンのステージ（ブックの中の場所でなければ NO_STAGE）
  const [stage, setStage] = useState(NO_STAGE)
  const next = useRef<HTMLButtonElement>(null)
  const previous = useRef<HTMLButtonElement>(null)
  const spot = run.spots[run.at] as TourSpot
  const last = run.at === run.spots.length - 1

  useEffect(() => {
    setStage(NO_STAGE)
    if (isBookSpot(spot)) showSpot(spot, setStage)
    else if (spot.view !== undefined) showView(spot.view)
  }, [spot, showSpot, showView])
  // キーはツアーの中に焦点があるときだけツアーが引くので、焦点を外へ落とさない（［前へ］が押せなくなった・確かめを閉じたときは［次へ］へ）
  useEffect(() => {
    if (asking) return
    const at = document.activeElement
    if (!at || at === document.body || (at === previous.current && run.at === 0)) next.current?.focus()
  }, [run.at, asking])
  // ランドマークを指す間は、その準備を呼び、入れ物（メニューなど）の中の物なら見せたまま持ってもらう（スポットを離れたら離して戻す。ここに留まって終えるなら、準備は残す）
  const staying = useRef(false)
  useEffect(() => {
    if (!isLandmarkSpot(spot)) return
    const release = presentLandmark(spot.landmark)
    return () => release(staying.current)
  }, [spot])

  const target = useCallback((): WindowBox | null => {
    if (isLandmarkSpot(spot)) {
      const el = landmarkElement(spot.landmark)
      return el ? boxAround([el]) : null
    }
    if (!isBookSpot(spot) || !spot.ids || stage === NO_STAGE) return null
    const els = spot.ids.flatMap(id => anchorElementIn(stage, id)?.el ?? [])
    return boxAround(els)
  }, [spot, stage])
  // 指す物が無いと出すのは、ブックの中の場所なら、そのページを開き終えてから（開いている途中は出さない）
  const pointing = isLandmarkSpot(spot) || (isBookSpot(spot) && spot.ids !== undefined && stage !== NO_STAGE)

  const step = (by: -1 | 1) => update(now => (now && now.key === run.key ? steppedBy(now, by) : now))
  const end = (back: boolean, outcome: TourOutcome) => {
    staying.current = !back
    reset()
    reportEnd(run, outcome)
    leave(run, back)
  }
  const prev = () => step(-1)
  const forward = () => (last ? end(true, "finished") : step(1))

  return (
    <>
      <CutoutModal label={t("Tour")} target={target} focus={next} keyScope={TOUR_SCOPE}>
        {pointed => (
          <div className={styles.bubble}>
            <button type="button" className={styles.close} aria-label={t("End tour")} onClick={() => setAsking(true)}>
              ×
            </button>
            <CompactMarkdown className={styles.text} text={spot.text} of={`${run.key}:${run.at}`} onSkin inheritSize />
            {pointing && !pointed && (
              <p className={styles.missing}>{t("(What this points at is not on the screen now)")}</p>
            )}
            <div className={styles.row}>
              <button ref={previous} type="button" className={dialog.plain} disabled={run.at === 0} onClick={prev}>
                {t("Previous spot")}
              </button>
              <span className={styles.count}>
                {run.at + 1} / {run.spots.length}
              </span>
              <button ref={next} type="button" className={dialog.submit} onClick={forward}>
                {last ? t("Finish the tour") : t("Next spot")}
              </button>
            </div>
          </div>
        )}
      </CutoutModal>
      {asking && (
        <Confirm
          message={t("End the tour?")}
          ok={t("Back to where you started")}
          cancel={t("Continue the tour")}
          others={[{ label: t("Stay here"), onClick: () => end(false, "stopped") }]}
          width={END_WIDTH}
          onOk={() => end(true, "stopped")}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  )
}
