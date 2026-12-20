// 見せているツアーを描く: 指す物を抜いて重ねるモーダルに、スポットの吹き出し（Markdown の文・前へ・n / m・次へか終わる・×）を出す。
// スポットがブックの中の場所なら、次へ・前へで、ツアーのスクリーン（tour-screen.tsx）のステージに開いて見せる。指す物が今の画面に無ければ、吹き出しだけを真ん中に出す。
// ページ（かブック）だけを指すスポットは、ステージに見えているページの全体を指し、吹き出しはページに重ならない窓の隅に置く（どの隅も重なれば横長で低く）。その間は、抜いた所で回したホイールでページを送れる。
// 吹き出しの右上の — で畳むと、前へ・n / m・次へ・開くだけの小さな吹き出しを窓の隅に出す（スポットを替えると開き直す）。
// 出している間、後ろの操作は止める（キーはツアーの範囲だけで引く。← → で前へ・次へ、Escape は × と同じで、どれもキーバインド）。× と Escape は「ツアーを終えますか？」と聞き、
// 開始前の場所に戻る（ツアーのスクリーンを閉じる）・ここに留まる（ツアーのスクリーンと、今のスポットのランドマークの準備を残す。ツアー用データのあるツアーには出さない）で終え、やめれば続ける。最後のスポットの［終わる］は、開始前の場所に戻って終える。
// スポットが絵（列挙 tour-picture の値）を名指せば、左に文、右に、値を足したプラグインが結んだ絵を出す（吹き出しを広く。スポットが pictureBelow なら、広げずに絵を文の下に出す）。吹き出しの上の辺には鳥（ツナギドリ）が 1 羽いて、始めると飛んできて、スポットが替わるたびに前の吹き出しの上の辺から飛び移り、
// 終えると最後の吹き出しの上の辺から飛び去る
import { isValidElement, useCallback, useEffect, useMemo, useRef, useState, type WheelEvent } from "react"
import { NO_STAGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { usePluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { BIRD_KIND_TSUNAGIDORI } from "../birds"
import { BirdWalk, birdClass } from "../birds/BirdWalk"
import { Confirm } from "../dialog-host/Confirm"
import { CutoutModal } from "../dialog-host/CutoutModal"
import { boxAround } from "../dialog-host/cutout-holes"
import type { WindowBox } from "../dialog-host/cutout-place"
import dialog from "../dialog-host/Dialog.module.css"
import { kit } from "../kit"
import { landmarkElement, landmarkShownWith, presentLandmark } from "../landmark/landmarks"
import { screenMoving } from "../landmark/moving"
import { scrolledJustNow } from "../landmark/scroll-to-see"
import { CompactMarkdown } from "../markdown/CompactMarkdown"
import { anchorElementIn } from "../stand/anchor-find"
import { CUTOUT_MARK } from "../utils/layer"
import { TOUR_SCOPE } from "./commands"
import { FoldedBubble } from "./FoldedBubble"
import { useEndTour } from "./hooks"
import { SceneView } from "./SceneView"
import { isBookSpot, isLandmarkSpot, type ShownSpot } from "./spot"
import { isSceneRun, type SpotRun, steppedBy, TOUR_RUN, type TourOutcome } from "./state"
import styles from "./Tour.module.css"
import { useShowTourMadeScreen, useShowTourSpot, useShowTourView, useWheelTourPage } from "./tour-screen"
import { pageBoxOn } from "./whole-page"

// 「ツアーを終えますか？」の枠の幅（3 つのボタンを 1 行に並べる）
const END_WIDTH = 440

// 鳥の止まる所の、画面の上の辺（左の端 left・高さ top・幅 width）
interface Perch {
  left: number
  top: number
  width: number
}

export function TourHost() {
  const run = usePluginState(kit, TOUR_RUN)
  const t = useMessages(kit)
  // 終えたツアーの鳥が飛び去る所（飛び去り終えるか、次のツアーを始めるまで）
  const [leaving, setLeaving] = useState<Perch | null>(null)
  if (run && isSceneRun(run)) return <SceneView run={run} />
  if (run) return <TourView run={run} onEnd={setLeaving} />
  if (!leaving) return null
  return (
    <div
      className={styles.leaving}
      data-tour-bird
      style={{ left: leaving.left, top: leaving.top - BIRD_ROOM, width: leaving.width }}
    >
      <BirdWalk bird={TOUR_BIRD} arrival="none" leaving onGone={() => setLeaving(null)} awayLabel={t("Tour")}>
        {style => <span className={birdClass} style={style} aria-hidden />}
      </BirdWalk>
    </div>
  )
}

const TOUR_BIRD = BIRD_KIND_TSUNAGIDORI.id
// 鳥の歩く所の高さ（BirdWalk の歩く所。足元はその下の辺）
const BIRD_ROOM = 48

function TourView({ run, onEnd }: { run: SpotRun; onEnd: (perch: Perch | null) => void }) {
  const t = useMessages(kit)
  const pictures = useUiCatalog().enumValueIcons
  const update = useUpdatePluginState(kit, TOUR_RUN)
  const showSpot = useShowTourSpot()
  const showMadeScreen = useShowTourMadeScreen()
  const showView = useShowTourView()
  const endTour = useEndTour()
  const asking = run.asking
  const setAsking = (now: boolean) => update(was => (was && was.key === run.key ? { ...was, asking: now } : was))
  // 見せているスポットを開いたツアーのスクリーンのステージ（ブックの中の場所でなければ NO_STAGE）
  const [stage, setStage] = useState(NO_STAGE)
  const next = useRef<HTMLButtonElement>(null)
  const previous = useRef<HTMLButtonElement>(null)
  const spot = run.spots[run.at] as ShownSpot
  // 鳥の止まる所（吹き出しの上の辺）を毎こま測る。スポットが替わったら、吹き出しが動き終える（2 こま同じ所にいる）まで待ってから、
  // 前のスポットで止まっていた所から鳥を飛び移らせる（動く前に飛ばすと、飛び移る道のりを測れない）
  const perch = useRef<HTMLDivElement>(null)
  const perchAt = useRef<Perch | null>(null)
  const [birdAt, setBirdAt] = useState(run.at)
  const shownAt = useRef(run.at)
  shownAt.current = run.at
  const landedAt = useRef(birdAt)
  landedAt.current = birdAt
  useEffect(() => {
    let frame = 0
    let was: Perch | null = null
    let still = 0
    const measure = () => {
      const r = perch.current?.getBoundingClientRect()
      const now = r && r.width > 0 ? { left: r.left, top: r.bottom, width: r.width } : null
      const settling = perch.current?.closest("[data-settling]") // 吹き出しの置き場所がまだ決まらない
      still =
        !settling && now && was && now.left === was.left && now.top === was.top && now.width === was.width
          ? still + 1
          : 0
      was = now
      if (landedAt.current === shownAt.current) {
        if (now) perchAt.current = now
      } else if (still >= 2) setBirdAt(shownAt.current)
      frame = requestAnimationFrame(measure)
    }
    measure()
    return () => cancelAnimationFrame(frame)
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 飛び移るときの、前のスポットで止まっていた所
  const hopFrom = useMemo(() => perchAt.current, [birdAt])
  const opened = useMatomezuState(s => s.dialog?.id) // スポットが開いたダイアログ（幕はその上に出す）
  const last = run.at === run.spots.length - 1
  // 文の下の絵（絵を描くプラグインが結んだ物。結んでいなければ出さない）
  const bound = spot.picture === undefined ? undefined : pictures.get(spot.picture)
  const picture = isValidElement(bound) ? bound : undefined

  useEffect(() => {
    setStage(NO_STAGE)
    if (isBookSpot(spot)) showSpot(spot, setStage)
    else if (spot.opens && "screen" in spot.opens) showMadeScreen(spot.opens)
    else if (spot.opens) showSpot({ text: spot.text, ...spot.opens }, setStage)
    else if (spot.view !== undefined) showView(spot.view)
  }, [spot, showSpot, showMadeScreen, showView])
  // キーはツアーの中に焦点があるときだけツアーが引くので、焦点を外へ落とさない（［前へ］が押せなくなった・確かめを閉じたときは［次へ］へ）
  useEffect(() => {
    if (asking) return
    const at = document.activeElement
    if (!at || at === document.body || (at === previous.current && run.at === 0)) next.current?.focus()
  }, [run.at, asking])
  // ランドマークを指す間は、その準備を呼び、入れ物（メニューなど）の中の物なら見せたまま持ってもらう（スポットを離れたら離して戻す。ここに留まって終えるなら、準備は残す）
  const staying = useRef(false)
  const preparing = useRef<() => boolean>(() => false) // ランドマークの準備を呼ぶのを待っているか
  useEffect(() => {
    if (!isLandmarkSpot(spot)) return
    const { release, waiting } = presentLandmark(spot.landmark)
    preparing.current = waiting
    return () => {
      preparing.current = () => false
      release(staying.current)
    }
  }, [spot])

  const target = useCallback((): WindowBox | null => {
    if (isLandmarkSpot(spot)) {
      const el = landmarkElement(spot.landmark)
      return el ? boxAround([el]) : null
    }
    if (!isBookSpot(spot) || stage === NO_STAGE) return null
    if (!spot.ids) return pageBoxOn(stage)
    const els = spot.ids.flatMap(id => anchorElementIn(stage, id)?.el ?? [])
    return boxAround(els)
  }, [spot, stage])
  // ランドマークの準備が出した物（ボタンが出した画面など）も、一緒に抜いて見せる
  const also = useCallback((): readonly WindowBox[] => {
    if (!isLandmarkSpot(spot)) return []
    const el = landmarkShownWith(spot.landmark)
    const box = el && el !== landmarkElement(spot.landmark) ? boxAround([el]) : null
    return box ? [box] : []
  }, [spot])
  // 画面の遷移と準備が済むまでは、吹き出しを出さずに待つ（ツアーそのものの動きは数えない）
  const moving = useCallback(
    () => preparing.current() || scrolledJustNow() || screenMoving(el => !el.closest(`[${CUTOUT_MARK}]`)),
    [],
  )
  const expects = isLandmarkSpot(spot) || isBookSpot(spot)
  // 指す物が無いと出すのは、ブックの中の場所なら、そのページを開き終えてから（開いている途中は出さない）
  const pointing = isLandmarkSpot(spot) || (isBookSpot(spot) && stage !== NO_STAGE)
  // ページ（かブック）だけを指すスポット: ページ全体を抜き、吹き出しはページに重ならない隅に置く
  const wholePage = isBookSpot(spot) && spot.ids === undefined
  // 吹き出しを畳んだスポット（スポットを替えると開き直す）
  const of = `${run.key}:${run.at}`
  const [foldedAt, setFoldedAt] = useState<string | null>(null)
  const folded = foldedAt === of
  // ページ全体を指す間は、抜いた所で回したホイールだけ後ろへ通し、ページを送る（紙のあるページは紙をずらし、無いページは中のスクロールする所を送る）
  const wheelPage = useWheelTourPage()
  const wheel = (e: WheelEvent<HTMLDialogElement>) => {
    if (wholePage && stage !== NO_STAGE) wheelPage(stage, e)
  }

  const step = (by: -1 | 1) =>
    update(now => (now && !isSceneRun(now) && now.key === run.key ? steppedBy(now, by) : now))
  const end = (back: boolean, outcome: TourOutcome) => {
    staying.current = !back
    onEnd(perchAt.current)
    endTour(run, back, outcome)
  }
  const prev = () => step(-1)
  const forward = () => (last ? end(true, "finished") : step(1))

  return (
    <>
      <CutoutModal
        label={t("Tour")}
        target={target}
        also={also}
        focus={next}
        keyScope={TOUR_SCOPE}
        above={opened}
        wide={!folded && picture !== undefined && !spot.pictureBelow}
        settle={{ of, moving, expects }}
        corner={folded ? "always" : wholePage ? "first" : undefined}
        small={folded}
        onWheel={wheel}
      >
        {pointed => {
          const bird = (
            <div ref={perch} className={styles.perch} data-tour-bird>
              {birdAt === run.at && (
                <BirdWalk key={birdAt} bird={TOUR_BIRD} arrival="fly" origin={hopFrom} awayLabel={t("Tour")}>
                  {style => <span className={birdClass} style={style} aria-hidden />}
                </BirdWalk>
              )}
            </div>
          )
          if (folded)
            return (
              <FoldedBubble
                bird={bird}
                at={run.at}
                count={run.spots.length}
                previous={previous}
                next={next}
                onPrevious={prev}
                onNext={forward}
                onUnfold={() => setFoldedAt(null)}
              />
            )
          return (
            <div className={styles.bubble}>
              <div className={styles.corner}>
                <button
                  type="button"
                  className={styles.cornerButton}
                  aria-label={t("Fold the tour bubble")}
                  onClick={() => setFoldedAt(of)}
                >
                  —
                </button>
                <button
                  type="button"
                  className={styles.cornerButton}
                  aria-label={t("End tour")}
                  onClick={() => setAsking(true)}
                >
                  ×
                </button>
              </div>
              {bird}
              {picture === undefined ? (
                <CompactMarkdown
                  className={styles.text}
                  text={spot.text}
                  of={`${run.key}:${run.at}`}
                  onSkin
                  inheritSize
                />
              ) : (
                <div className={styles.withPicture} data-below={spot.pictureBelow}>
                  <CompactMarkdown
                    className={styles.text}
                    text={spot.text}
                    of={`${run.key}:${run.at}`}
                    onSkin
                    inheritSize
                  />
                  <div className={styles.picture}>{picture}</div>
                </div>
              )}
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
          )
        }}
      </CutoutModal>
      {asking && (
        <Confirm
          message={t("End the tour?")}
          ok={t("Back to where you started")}
          cancel={t("Continue the tour")}
          // ツアー用データのあるツアーは、終えると作った物が消えるので、ここに留まれない
          others={run.made ? [] : [{ label: t("Stay here"), onClick: () => end(false, "stopped") }]}
          width={END_WIDTH}
          onOk={() => end(true, "stopped")}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  )
}
