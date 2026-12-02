// 利用者が OS やブラウザで、動きを減らす設定（prefers-reduced-motion）をしているか。読むたびに今の設定を見る（window の無い所では減らさない）
export const reducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
