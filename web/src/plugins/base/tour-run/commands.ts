// ツアーのキー: ツアーを出している間だけの範囲（指す物を抜いて重ねるモーダルが名乗り、外の範囲へキーを渡さない）と、前へ・次へ・終えるかを聞くコマンド
import { kit } from "../kit"
import { isSceneRun, NO_TOUR, steppedBy, TOUR_RUN } from "./state"

// ツアーを出している間のキーの範囲
export const TOUR_SCOPE = kit.name("tour")
export const TOUR_KEY_SCOPE = kit.defineKeyScope({ id: "tour", title: "Tour", commandsFrom: "screen" })

// 見せているスポットを、前か次のスポットにする（最初より前・最後より後へは動かない。終えるのは吹き出しの［終わる］。ツアーの場面を持つツアーは、押して進めるので移らない）
export const TOUR_MOVE = kit.defineScreenCommand({
  id: "tour-move",
  title: "Move through the tour",
  run: (_ctx, a, { by }: { by: -1 | 1 }) =>
    a.updatePluginState(TOUR_RUN, now => (now === NO_TOUR || isSceneRun(now) ? now : steppedBy(now, by))),
  when: ctx => {
    const run = ctx.pluginState(TOUR_RUN)
    return run !== NO_TOUR && !isSceneRun(run)
  },
})

// 「ツアーを終えますか？」と聞く（吹き出しの × と同じ）
export const TOUR_END_ASK = kit.defineScreenCommand({
  id: "tour-end-ask",
  title: "End tour",
  run: (_ctx, a) => a.updatePluginState(TOUR_RUN, now => (now === NO_TOUR ? now : { ...now, asking: true })),
  when: ctx => ctx.pluginState(TOUR_RUN) !== NO_TOUR,
})

export const TOUR_KEYS = [
  kit.defineKey({ id: "tour-end-ask-escape", key: "Escape", command: TOUR_END_ASK.id, scope: TOUR_SCOPE }),
  kit.defineKey({
    id: "tour-previous",
    title: "Previous tour spot",
    key: "ArrowLeft",
    command: TOUR_MOVE.id,
    args: { by: -1 },
    scope: TOUR_SCOPE,
  }),
  kit.defineKey({
    id: "tour-next",
    title: "Next tour spot",
    key: "ArrowRight",
    command: TOUR_MOVE.id,
    args: { by: 1 },
    scope: TOUR_SCOPE,
  }),
]
