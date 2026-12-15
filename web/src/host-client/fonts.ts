// ページの字のフォント（Noto Sans JP・KR・SC・TC）を読む。フォントのファイルと @font-face は、ビルドで画面の隣の fonts/ に置く（scripts/fonts.ts copy）。
// 字の範囲ごとに分けたファイルなので、ブラウザは使う字の分だけを取りに行く。読み終わるまでは代わりのフォントで描く（大きさと行は base の文字の幅（plugins/base/text）が決めるので変わらない）。
// 頼まれた字体のよく使う字の範囲（fonts/first.json の、その字体の字が指す範囲。ふつうと太字）は、@font-face を読んだあと手の空いたときに先に読む（初めてページを描くときに、取りに行って描き直さない）。
// どの字体を頼むかは base が今の言語で決める（preloadFont。WindowIo からインスタンスに渡す）
const WEIGHTS = [400, 700] as const

// 字の @font-face のファイル（画面の文書の場所から引く）
export const FONTS_CSS = "fonts/page-fonts.css"
// 字体の名前 → 先に読む字
const FIRST_JSON = "fonts/first.json"

export interface FontLoader {
  // 字体 family（引用符の無い名前）のよく使う字の範囲を先に読む。同じ字体は 1 度だけ。@font-face を読み終える前の頼みは、読み終えてから
  preloadFont: (family: string) => void
}

// 窓の物のうち、字を読むのに使う物（テストは差し替える）
export interface FontWindow {
  doc: Pick<Document, "createElement" | "head" | "fonts">
  fetch: (url: string) => Promise<Response>
}

// @font-face の link を置き、先に読む口を返す。先に読めなくても描くときに取りに行くだけなので、失敗は捨てる
export function loadFonts(win: FontWindow = { doc: document, fetch: url => fetch(url) }): FontLoader {
  const { doc } = win
  const link = doc.createElement("link")
  link.rel = "stylesheet"
  link.href = FONTS_CSS
  const ready = new Promise<void>(resolve => link.addEventListener("load", () => resolve(), { once: true }))
  doc.head.append(link)
  let first: Promise<Record<string, string>> | undefined
  const firstText = () => {
    first ??= win.fetch(FIRST_JSON).then(res => (res.ok ? (res.json() as Promise<Record<string, string>>) : {}))
    return first
  }
  const asked = new Set<string>()
  return {
    preloadFont: family => {
      if (asked.has(family)) return
      asked.add(family)
      void ready.then(() =>
        whenIdle(
          () =>
            void firstText()
              .then(texts => {
                const text = texts[family]
                if (!text) return
                return Promise.all(WEIGHTS.map(w => doc.fonts.load(`${w} 16px "${family}"`, text)))
              })
              .catch(() => undefined),
        ),
      )
    },
  }
}

function whenIdle(run: () => void) {
  if ("requestIdleCallback" in window) window.requestIdleCallback(() => run())
  else setTimeout(run, 0)
}
