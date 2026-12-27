// スタンドのレイヤー（スタンド・吹き出しを浮かべる所。anchors.tsx の StandLayer が描く）の中かを見分ける

// スタンドのレイヤーの要素に付ける属性のセレクタ（CSS でも [data-stand-layer] で名指す。base の外の CSS も読むので、属性の名前は約束）
export const STAND_LAYER_SELECTOR = "[data-stand-layer]"

// 要素 el がスタンドのレイヤーの中か
export const inStandLayer = (el: Element): boolean => el.closest(STAND_LAYER_SELECTOR) !== null
