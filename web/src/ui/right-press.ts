// 右ボタンの押し続け: ブラウザが右クリックを知らせるのは、Windows では離したとき、Mac・Linux では押したとき。
// 右ボタンを押している間に開こうとしたメニューは待たせ、離したときに開く（どの OS でも離したときに出る）。
// 長押しでほかのもの（右プレスメニューなど）を出したら、待たせていたメニューと、離したあとに届く右クリックを捨てる。
// 押し続けは窓に 1 つなので、読み込んだときに window で受ける（ステージの中の iframe の中の押し続けは、base/utils/iframes.tsx が iframe の要素で起きたことにして渡す）

const press = { held: false, pending: null as (() => void) | null, suppressed: false }
if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    e => {
      if (e.button !== 2 || e.pointerType !== "mouse") return
      Object.assign(press, { held: true, pending: null, suppressed: false })
    },
    true,
  )
  window.addEventListener("mouseup", e => {
    if (e.button !== 2 || !press.held) return
    const open = press.suppressed ? null : press.pending
    Object.assign(press, { held: false, pending: null })
    open?.()
  })
  // 窓から焦点が外れたら止める（窓の中の iframe へ移っただけなら止めない。iframe の中を押すと焦点が移る）
  window.addEventListener("blur", () => {
    if (!document.hasFocus()) Object.assign(press, { held: false, pending: null })
  })
}

// 今の右ボタンの押し続けで、開くのを捨てるか
export const rightPressSuppressed = (): boolean => press.suppressed

// 今の右ボタンの押し続けでは、開かない（待たせていたものも、離したあとに届くものも捨てる）
export function suppressRightPress(): void {
  Object.assign(press, { pending: null, suppressed: true })
}

// open を、右ボタンを押している間なら離したときに行い、押していなければすぐ行う
export function openOnRightRelease(open: () => void): void {
  if (press.held) press.pending = open
  else open()
}
