// 浮いた窓の印: 画面の上に浮いて出る小さな窓（吹き出し・確かめ・色の選び・検索など）が、自分の要素に付ける属性。
// 鳥ツールは、囲んだ四角が浮いた窓に掛かれば、その下の画面の所として拾わない（ダイアログの枠は付けない）
export const FLOATING_ATTR = "data-floating-window"
export const FLOATING_WINDOW = { [FLOATING_ATTR]: "" } as const
