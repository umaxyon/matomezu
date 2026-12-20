// ステージ stage の表示領域の要素（ステージのビューが data-stage に id を付けて描く。描いていなければ null）
export const stageElement = (stage: string): Element | null =>
  document.querySelector(`[data-stage="${CSS.escape(stage)}"]`)

// 紙の面の要素に付ける印（紙のあるページだけ描く）
export const PAPER_SURFACE_MARK = "data-paper-surface"

// ステージ stage に描いた紙の面の要素（紙の無いページか、描いていなければ null）
export const paperElementIn = (stage: string): Element | null =>
  stageElement(stage)?.querySelector(`[${PAPER_SURFACE_MARK}]`) ?? null
