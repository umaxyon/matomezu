// 画面の場所の URL（host-client/location.ts の sc の値）を組む・読む e2e の補助。形は location.ts の型を読む（値は読まない）
import type { Page } from "@playwright/test"
import type { Written, WrittenStages } from "../../web/src/host-client/location"
import { storedBooks } from "./stored"

// a を省いてよい Written（手で組む URL の形。a が無ければ、読むときにスクリーンアレンジメントを空とする）
type WrittenWithoutArrangement = Omit<Written, "a"> & { a?: string }

// 開いた直後（URL が無いとき）はコントロールセンターがカレントスクリーンになる
export const CONTROL_CENTER_URL = "/"
export const CONTROL_CENTER_SCREEN_DEF = "@matomezu/control-center:screen"
export const BOOK_SCREEN_DEF = "@matomezu/base:book-screen"

type WrittenScreen = WrittenWithoutArrangement["s"][number]

// スクリーン screens を並べ、order の順（既定は並べた順）にカレントにした場所の URL
export const placeUrl = (screens: readonly WrittenScreen[], order = screens.map(s => s.i)): string => {
  const place: WrittenWithoutArrangement = { s: [...screens], o: order }
  return `/?sc=${encodeURIComponent(JSON.stringify(place))}`
}

// コントロールセンター c1
export const controlCenterScreen: WrittenScreen = { i: "c1", d: CONTROL_CENTER_SCREEN_DEF }

// ステージごとにブック book（null は何も開かないステージ）のページ page（無ければ開かない）を開き、カレントのステージを current にしたブックスクリーン c2
export const bookScreen = (stages: readonly { book: string | null; page?: string }[], current = 0): WrittenScreen => ({
  i: "c2",
  d: BOOK_SCREEN_DEF,
  g: { l: stages.map(({ book, page }) => ({ b: book, p: page, v: [1, 0, 0] })), c: current, r: 0.5 },
})

// チケット ticket のチケットスクリーン c3
export const ticketScreen = (ticket: string): WrittenScreen => ({
  i: "c3",
  d: "@matomezu/taskboard:ticket-screen",
  p: { ticket },
})

// ステージごとにブック book（null は何も開かないステージ）のページ page（無ければ開かない）を開き、カレントのステージを current にしたブックスクリーンが
// カレントスクリーンになっている場所の URL（コントロールセンター c1 の後ろに、ブックスクリーン c2）
export const stagesUrl = (stages: readonly { book: string | null; page?: string }[], current = 0): string =>
  placeUrl([controlCenterScreen, bookScreen(stages, current)])

// ブック book（無ければ、何も開かないステージ）のページ page（無ければ開かない）を開いたブックスクリーンがカレントスクリーンになっている場所の URL
export const bookScreenUrl = (book: string | null, page?: string): string => stagesUrl([{ book, page }])

// 常駐に在る最初のブック（無ければ、何も開かないステージ）を開いたブックスクリーンがカレントスクリーンになっている場所へ行く（開いた直後の窓はブックスクリーンを持たない）
export async function openFirstBook(page: Page) {
  const first = (await storedBooks(page.request))[0] as { id: string } | undefined
  await page.goto(bookScreenUrl(first?.id ?? null))
}

// チケット ticket のチケットスクリーンがカレントスクリーンになっている場所の URL（後ろにコントロールセンター c1）
export const ticketUrl = (ticket: string): string => placeUrl([controlCenterScreen, ticketScreen(ticket)])

// URL に書かれた画面の場所（無ければ null）
export const urlPlace = (page: { url(): string }): Written | null =>
  JSON.parse(new URL(page.url()).searchParams.get("sc") ?? "null")

// URL の、カレントスクリーンの定義の id
export const urlCurrentScreen = (page: { url(): string }): string | undefined => {
  const place = urlPlace(page)
  return place?.s.find(x => x.i === place.o.at(-1))?.d
}

// URL の、いちばん最近カレントにしたブックスクリーンのステージの並び（左から）
export const urlStages = (page: { url(): string }): WrittenStages["l"] => {
  const place = urlPlace(page)
  const recent = [...(place?.o ?? [])].reverse().find(id => place?.s.find(x => x.i === id)?.g)
  return place?.s.find(x => x.i === recent)?.g?.l ?? []
}
