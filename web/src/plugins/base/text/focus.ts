// 入力Form の名乗りと焦点: 文字を打つ入力Form（TextField・TextArea・RichInput）が、焦点を受けられる要素ごとに名乗る。
// 名乗りは要素に付く表（WeakMap）に置き、画面の状態にしない（焦点と選びはブラウザが持つので、要素から引く）。
// 焦点のある入力Form を引く所は、画面のコマンド（入力補助パネルを開く）の when・run も読む

// 入力補助パネルから見た入力Form 1 つ
export interface TextTarget {
  readonly key: string // 入力Form を見分けるキー（開いている補助のプラグイン状態に書く。描き直しても変わらない）
  readonly element: HTMLElement
  before(): string // 書く所の前の字（範囲を選んでいれば、その頭の前。焦点が外れていれば、外れたときの所）
  // 選んでいた所に字 text を挿す（焦点を入力Form に戻す）。replaces を渡せば、書く所の前が replaces で終わるときだけ、それごと置き換える
  insert(text: string, replaces?: string): void
  caretRect(): DOMRect // 書く所の画面の上の位置（入力サジェストを、書いている所のすぐ下に出す）
}

// 焦点のある所に入力Form が無いときの値
export const NO_TEXT_TARGET: unique symbol = Symbol("no text target")

const targets = new WeakMap<Element, TextTarget>()
let keys = 0

// 入力Form の新しいキー
export const newTextTargetKey = (): string => `text-${++keys}`

// 要素 el が入力Form target だと名乗る（返す関数で外す）
export function bindTextTarget(el: Element, target: TextTarget): () => void {
  targets.set(el, target)
  return () => {
    if (targets.get(el) === target) targets.delete(el)
  }
}

// 要素 el が名乗った入力Form（無ければ NO_TEXT_TARGET）
const textTargetOf = (el: Element | null): TextTarget | typeof NO_TEXT_TARGET =>
  (el && targets.get(el)) ?? NO_TEXT_TARGET

// 焦点のある入力Form（無ければ NO_TEXT_TARGET）
export const focusedTextTarget = (): TextTarget | typeof NO_TEXT_TARGET =>
  typeof document === "undefined" ? NO_TEXT_TARGET : textTargetOf(document.activeElement)
