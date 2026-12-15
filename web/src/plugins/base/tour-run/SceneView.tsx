// ツアーの場面を持つツアーを描く: 中央の説明（題・文・絵・［やってみる］）→ 押す所だけを明るくして押させる → 結果（［次のツアーの場面へ］）をツアーの場面ごとに繰り返し、
// 最後に「おわり」の説明を出す。押させる間と結果の間は、窓の右下にツアーの場面の一覧と［代わりに進める］［やめる］を出す。
// ツアーの場面が終わったかは、窓の中だけの書き込みを始めてから行ったアクション（store の windowOnlyDone）で見る。
// 終わったら、続くツアー用データ（ツアーの場面の after）を作ってから結果を出す。作れなければ、ツアーを終えてトーストで知らせる
import { isValidElement, useCallback, useEffect, useRef, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { useReadPluginState, useResetPluginState, useUpdatePluginState } from "../../../ui/plugin-state-hooks"
import { useInstance, useMatomezuState, useReadState, useUiCatalog } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { CutoutModal } from "../dialog-host/CutoutModal"
import dialog from "../dialog-host/Dialog.module.css"
import { PressCurtain } from "../dialog-host/PressCurtain"
import { kit } from "../kit"
import { landmarkElement, landmarkElements } from "../landmark/landmarks"
import { CompactMarkdown } from "../markdown/CompactMarkdown"
import { NOTE_STAND } from "../note"
import { TOUR_SCOPE } from "./commands"
import { useEndTour } from "./hooks"
import { useLeaveBirdTool } from "./kept-window"
import { removeTourNotes } from "./remove-notes"
import styles from "./Scene.module.css"
import { type ShownPress, type ShownScene, sceneDone } from "./scenes"
import { isSceneRun, type SceneRun, TOUR_RUN } from "./state"
import tour from "./Tour.module.css"
import { makeTourData, NOT_PREPARED } from "./tour-data"
import { useShowTourView } from "./tour-screen"

const END_WIDTH = 440
// 押す所が画面に無いまま、これだけ経ったらツアーの場面の画面を出し直す（ミリ秒）
const LOST_AFTER = 3000

// 今、押してよい所が画面に無い
const NOTHING_TO_PRESS = null

const pressable = (el: HTMLElement): boolean => !el.matches(":disabled") && el.getAttribute("aria-disabled") !== "true"

// 並び presses のうち、今押させる物の番号 at と要素 els。見えていて押せる物のある、一番後ろの 1 つ
// （並びは押す順の番号ではない: あとに書いた物が見えていれば、そちらを押させる）
function pressNow(
  presses: readonly ShownPress[],
): { at: number; els: readonly HTMLElement[] } | typeof NOTHING_TO_PRESS {
  for (let at = presses.length - 1; at >= 0; at--) {
    const els = (presses[at]?.landmarks ?? []).flatMap(name => landmarkElements(name).filter(pressable))
    if (els.length > 0) return { at, els }
  }
  return NOTHING_TO_PRESS
}

export function SceneView({ run }: { run: SceneRun }) {
  const t = useMessages(kit)
  const update = useUpdateScene(run.key)
  const end = useEndTour()
  const scene = run.scenes[run.at]
  const ask = () => update(now => ({ ...now, asking: true }))
  return (
    <>
      {scene === undefined ? (
        <Explained
          key="ending"
          title={run.ending.title}
          text={run.ending.text}
          picture={run.ending.picture}
          count={t("Tour ending")}
          go={t("Finish the tour")}
          onGo={() => end(run, true, "finished")}
          onClose={ask}
        />
      ) : run.phase === "explain" ? (
        <Explain key={run.at} run={run} scene={scene} onClose={ask} />
      ) : run.phase === "press" ? (
        <Press key={run.at} run={run} scene={scene} onClose={ask} />
      ) : (
        <Result key={run.at} run={run} scene={scene} onClose={ask} />
      )}
      {run.asking && (
        <Confirm
          message={t("End the tour?")}
          ok={t("Back to where you started")}
          cancel={t("Continue the tour")}
          width={END_WIDTH}
          onOk={() => end(run, true, "stopped")}
          onCancel={() => update(now => ({ ...now, asking: false }))}
        />
      )}
    </>
  )
}

interface PartProps {
  run: SceneRun
  scene: ShownScene
  onClose: () => void
}

// 見せているツアーが、名 key のツアーの場面を持つツアーのときだけ変える関数
function useUpdateScene(key: string): (next: (now: SceneRun) => SceneRun) => void {
  const update = useUpdatePluginState(kit, TOUR_RUN)
  return useCallback(
    next => update(now => (now && isSceneRun(now) && now.key === key ? next(now) : now)),
    [update, key],
  )
}

// 中央の説明: 何番めか count・題・文・絵と、進むボタン go
function Explained({
  title,
  text,
  picture,
  count,
  go,
  onGo,
  onClose,
}: {
  title: string
  text: string
  picture: string | undefined
  count: string
  go: string
  onGo: () => void
  onClose: () => void
}) {
  const t = useMessages(kit)
  const pictures = useUiCatalog().enumValueIcons
  const bound = picture === undefined ? undefined : pictures.get(picture)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <CutoutModal label={title} target={NO_TARGET} focus={button} keyScope={TOUR_SCOPE} wide>
      {() => (
        <div className={styles.card}>
          <button type="button" className={tour.close} aria-label={t("End tour")} onClick={onClose}>
            ×
          </button>
          <span className={styles.count}>{count}</span>
          <h2 className={styles.title}>{title}</h2>
          <CompactMarkdown className={styles.text} text={text} of={title} onSkin inheritSize />
          {isValidElement(bound) && <div className={styles.picture}>{bound}</div>}
          <div className={styles.buttons}>
            <button ref={button} type="button" className={dialog.submit} onClick={onGo}>
              {go}
            </button>
          </div>
        </div>
      )}
    </CutoutModal>
  )
}
const NO_TARGET = () => null

function Explain({ run, scene, onClose }: PartProps) {
  const t = useMessages(kit)
  const read = useReadState()
  const update = useUpdateScene(run.key)
  const showView = useShowTourView()
  const leaveBird = useLeaveBirdTool()
  const resetStand = useResetPluginState(kit, NOTE_STAND)
  const start = () => {
    resetStand()
    if (scene.view !== undefined) showView(scene.view)
    leaveBird()
    const doneFrom = read().windowOnlyDone.length
    update(now => ({ ...now, phase: "press", doneFrom }))
  }
  return (
    <Explained
      title={scene.title}
      text={scene.text}
      picture={scene.picture}
      count={t("Scene {at} / {count}", { at: run.at + 1, count: run.scenes.length })}
      go={t("Try it")}
      onGo={start}
      onClose={onClose}
    />
  )
}

function Press({ run, scene, onClose }: PartProps) {
  const t = useMessages(kit)
  const showView = useShowTourView()
  const leaveBird = useLeaveBirdTool()
  const at = usePressedAt(scene, () => {
    if (scene.view !== undefined) showView(scene.view)
    leaveBird()
  })
  useFinishScene(run, scene)
  const targets = useCallback(() => pressNow(scene.presses)?.els ?? [], [scene])
  return (
    <PressCurtain
      label={scene.title}
      targets={targets}
      onEscape={onClose}
      panel={
        <Panel
          run={run}
          onClose={onClose}
          forward={{ onGo: () => targets()[0]?.click(), usable: at !== NOTHING_TO_PRESS }}
        />
      }
    >
      <CompactMarkdown
        className={styles.text}
        text={at === NOTHING_TO_PRESS ? t("One moment…") : (scene.presses[at]?.text ?? "")}
        of={`${run.key}:${run.at}:${at}`}
        onSkin
        inheritSize
      />
    </PressCurtain>
  )
}

// 今押させる物の番号（毎こま見る。画面に無ければ NOTHING_TO_PRESS）。無いまま LOST_AFTER を過ぎたら onLost を呼ぶ
function usePressedAt(scene: ShownScene, onLost: () => void): number | typeof NOTHING_TO_PRESS {
  const [at, setAt] = useState<number | typeof NOTHING_TO_PRESS>(NOTHING_TO_PRESS)
  const lost = useRef(onLost)
  lost.current = onLost
  useEffect(() => {
    let frame = 0
    let since = performance.now()
    const look = () => {
      const now = pressNow(scene.presses)?.at ?? NOTHING_TO_PRESS
      setAt(now)
      if (now !== NOTHING_TO_PRESS) since = performance.now()
      else if (performance.now() - since > LOST_AFTER) {
        since = performance.now()
        lost.current()
      }
      frame = requestAnimationFrame(look)
    }
    look()
    return () => cancelAnimationFrame(frame)
  }, [scene])
  return at
}

// ツアーの場面が終わるアクションを利用者が行ったら、続くツアー用データを作って結果の段へ進める（1 度だけ）
function useFinishScene(run: SceneRun, scene: ShownScene) {
  const instance = useInstance()
  const readState = useReadState()
  const { showToast } = useActions()
  const readRun = useReadPluginState(kit, TOUR_RUN)
  const update = useUpdateScene(run.key)
  const end = useEndTour()
  const showView = useShowTourView()
  const leaveBird = useLeaveBirdTool()
  const finished = useMatomezuState(s => sceneDone(s.windowOnlyDone, run.doneFrom, scene.ends))
  useEffect(() => {
    if (!finished) return
    const now = readRun()
    if (!now || !isSceneRun(now) || now.key !== run.key || now.at !== run.at || now.phase !== "press") return
    // 段を先に進め、描き直しで 2 度作らない
    update(was => ({ ...was, phase: "result" }))
    removeTourNotes(instance, readState(), now.made)
    const made = makeTourData(instance, scene.after, run.tour, now.made)
    if (made === NOT_PREPARED) {
      end(now, true, "stopped")
      showToast({ kind: "warn", message: kit.message("Could not go on with the tour") })
      return
    }
    update(was => ({ ...was, made }))
    if (scene.result.view !== undefined) showView(scene.result.view)
    leaveBird()
  }, [finished, readRun, readState, run, scene, update, instance, end, showToast, showView, leaveBird])
}

function Result({ run, scene, onClose }: PartProps) {
  const t = useMessages(kit)
  const update = useUpdateScene(run.key)
  const { landmark, title, text } = scene.result
  const shown = useCallback(() => {
    const el = landmark === undefined ? null : landmarkElement(landmark)
    return el ? [el] : []
  }, [landmark])
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => button.current?.focus(), [])
  const last = run.at === run.scenes.length - 1
  return (
    <PressCurtain
      label={title}
      targets={shown}
      showOnly
      onEscape={onClose}
      panel={<Panel run={run} onClose={onClose} />}
    >
      <p className={styles.bubbleTitle}>{title}</p>
      <CompactMarkdown className={styles.text} text={text} of={`${run.key}:${run.at}:result`} onSkin inheritSize />
      <div className={styles.buttons}>
        <button
          ref={button}
          type="button"
          className={dialog.submit}
          onClick={() => update(now => ({ ...now, at: now.at + 1, phase: "explain" }))}
        >
          {last ? t("Next spot") : t("Next scene")}
        </button>
      </div>
    </PressCurtain>
  )
}

// 窓の右下の一覧: ツアーの題・ツアーの場面の並び（済んだ・今・まだ）と、［代わりに進める］（押している間だけ）・［やめる］
function Panel({
  run,
  onClose,
  forward,
}: {
  run: SceneRun
  onClose: () => void
  forward?: { onGo: () => void; usable: boolean }
}) {
  const t = useMessages(kit)
  const doneTo = run.phase === "result" ? run.at + 1 : run.at
  return (
    <div className={`${dialog.cutoutBubble} ${styles.panel}`}>
      <p className={styles.panelTitle}>{run.title}</p>
      <ol className={styles.steps}>
        {run.scenes.map((s, i) => (
          <li key={s.step} className={styles.step} aria-current={i === run.at && i >= doneTo ? "step" : undefined}>
            <span className={styles.mark} aria-hidden="true">
              {i < doneTo ? "✓" : i + 1}
            </span>
            {s.step}
          </li>
        ))}
      </ol>
      <div className={styles.panelButtons}>
        {forward && (
          <button type="button" className={dialog.plain} disabled={!forward.usable} onClick={forward.onGo}>
            {t("Do it for me")}
          </button>
        )}
        <button type="button" className={dialog.plain} onClick={onClose}>
          {t("Stop the tour")}
        </button>
      </div>
    </div>
  )
}
