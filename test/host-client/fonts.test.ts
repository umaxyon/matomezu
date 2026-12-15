// ページの字のフォントを読む（host-client/fonts.ts）: 頼まれた字体のよく使う字を、@font-face を読み終えてから、字体ごとに 1 度だけ先に読む
import { expect, test } from "bun:test"
import { type FontWindow, loadFonts } from "../../web/src/host-client/fonts"

test("@font-face を読み終える前の頼みは読み終えてから読み、同じ字体は 1 度だけ読む", async () => {
  const loaded: string[] = []
  const appended: HTMLLinkElement[] = []
  const doc = {
    createElement: (tag: string) => document.createElement(tag),
    head: { append: (el: HTMLLinkElement) => void appended.push(el) },
    fonts: { load: async (font: string, text: string) => void loaded.push(`${font}:${text}`) },
  } as unknown as FontWindow["doc"]
  const fetched: string[] = []
  const fetchFirst = async (url: string) => {
    fetched.push(url)
    return new Response(JSON.stringify({ "Noto Sans JP": "あ", "Noto Sans KR": "가" }))
  }
  const settle = () => new Promise(r => setTimeout(r, 20))
  const fonts = loadFonts({ doc, fetch: fetchFirst })
  expect(appended[0]?.getAttribute("href")).toBe("fonts/page-fonts.css")
  fonts.preloadFont("Noto Sans KR")
  await settle()
  expect(loaded).toEqual([])
  appended[0]?.dispatchEvent(new Event("load"))
  await settle()
  expect(loaded).toEqual(['400 16px "Noto Sans KR":가', '700 16px "Noto Sans KR":가'])
  fonts.preloadFont("Noto Sans KR")
  fonts.preloadFont("Noto Sans JP")
  await settle()
  expect(loaded.slice(2)).toEqual(['400 16px "Noto Sans JP":あ', '700 16px "Noto Sans JP":あ'])
  expect(fetched).toEqual(["fonts/first.json"])
})
