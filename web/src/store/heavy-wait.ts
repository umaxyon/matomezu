// 時間のかかる計算を、処理中の表示（state の busy）を画面が描いてから行う所。計算の間は画面が固まり、描き始められないため。
// 待つ間にほかのコマンドやアクションを行うときは、先に待っている物を行う（押した順に行うため。clipboard-wait.ts の runWaiting が呼ぶ）。
// インスタンスごとに 1 つ作る（createMatomezuInstance）

import type { StoreOptions } from "./options"

export function createHeavyWait(deps: {
  changed: () => void // 待っている物の有り無しが変わった
  options: Pick<StoreOptions, "afterPaint">
}) {
  let held: (() => void) | null = null
  let running = false
  const runHeld = () => {
    const run = held
    if (run === null) return
    held = null
    running = true
    try {
      run()
    } finally {
      running = false
      deps.changed()
    }
  }
  return {
    // 計算 run を、画面が描いてから行う（描くのを待つ口が無ければ、その場で行う）
    hold: (run: () => void) => {
      const { afterPaint } = deps.options
      if (!afterPaint) return run()
      runHeld()
      held = run
      deps.changed()
      afterPaint(() => {
        if (held === run) runHeld()
      })
    },
    runHeld,
    busy: () => held !== null || running,
  }
}
