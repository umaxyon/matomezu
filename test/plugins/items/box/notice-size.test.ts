// 注意書きの大きさ: 高さは中身から決まり、題が無ければ本文は絵の右の列で折り返す。題だけが … で切れる
import { expect, test } from "bun:test"
import { TEXT_LOOK, textWidth } from "../../../../web/src/plugins/base"
import {
  NOTICE_LOOK as L,
  NOTICE_MIN_W,
  NOTICE_W,
  noticeCaptionWidth,
  noticeLayout,
  noticeSize,
  noticeTruncated,
} from "../../../../web/src/plugins/items/box/notice-size"

const MARK = L.mark + L.markGap

test("題と本文の高さは、題 1 行・間・本文の行に上下の余白を足した高さ。何も無ければ 1 行ぶん", () => {
  expect(noticeSize({ caption: "", body: "", marked: false }, undefined)).toEqual({
    w: NOTICE_W,
    h: 2 * L.padY + L.line,
  })
  expect(noticeSize({ caption: "注意", body: "一行目\n二行目", marked: true }, 200).h).toBe(
    2 * L.padY + L.line + L.gap + 2 * L.line,
  )
  expect(noticeSize({ caption: "", body: "a", marked: false }, 10).w).toBe(NOTICE_MIN_W)
})

test("題が無ければ、本文は絵の右の列で折り返し、題があれば中いっぱい", () => {
  const body = "あ".repeat(30)
  const plain = noticeLayout({ caption: "", body, marked: true }, 240)
  const titled = noticeLayout({ caption: "題", body, marked: true }, 240)
  expect(plain.bodyX).toBe(MARK)
  expect(plain.bodyY).toBe(0)
  expect(titled.bodyX).toBe(0)
  expect(titled.bodyY).toBe(L.line + L.gap)
  expect(plain.body.length).toBeGreaterThanOrEqual(titled.body.length)
  expect(noticeLayout({ caption: "", body, marked: false }, 240).bodyX).toBe(0)
})

test("題は 1 行に収まらなければ切れ、切らずに出す幅を答える。本文は切れない", () => {
  const caption = "とても長い題".repeat(6)
  const size = noticeSize({ caption, body: "あ".repeat(200), marked: true }, 160)
  const cut = noticeTruncated({ caption, body: "あ".repeat(200), marked: true }, size)
  expect(cut.parts).toEqual(["caption"])
  expect(cut.w).toBeGreaterThan(160)
  expect(noticeTruncated({ caption: "短い", body: "あ".repeat(200), marked: true }, size).parts).toEqual([])
})

test("題で広げる幅は、帯・余白・絵と題の幅", () => {
  const w = noticeCaptionWidth({ caption: "お知らせ", body: "", marked: true })
  expect(w).toBe(L.band + 2 * L.padX + MARK + Math.ceil(textWidth("お知らせ", TEXT_LOOK.caption)))
  expect(noticeCaptionWidth({ caption: "", body: "x", marked: true })).toBe(NOTICE_MIN_W)
})
