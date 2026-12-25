// 要素の見える範囲（clipBoxOf）: はみ出しを切る祖先の内側を重ね、切る祖先の外へ抜けた物と、箱を持たない祖先では切らない
import { afterEach, expect, test } from "bun:test"
import { clipBoxOf } from "../../../web/src/plugins/base/utils/scroll-clip"

afterEach(() => document.body.replaceChildren())

const OPEN = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
const CLIPPED = { left: 0, top: 0, right: 200, bottom: 100 }

// 200 × 100 のはみ出しを切る箱（style を足せる）の中に、style の要素を置く
function inBox(style: string, box = "") {
  const outer = document.createElement("div")
  outer.style.cssText = `overflow-x: hidden; overflow-y: hidden; transform: none; filter: none; ${box}`
  outer.getBoundingClientRect = () => new DOMRect(0, 0, 200, 100)
  Object.defineProperty(outer, "clientWidth", { value: 200 })
  Object.defineProperty(outer, "clientHeight", { value: 100 })
  const el = document.createElement("button")
  el.style.cssText = style
  outer.append(el)
  document.body.append(outer)
  return el
}

test("はみ出しを切る祖先の内側を答え、own なら自身が切る所も重ねる", () => {
  const el = inBox("")
  expect(clipBoxOf(el)).toEqual(CLIPPED)
  expect(clipBoxOf(el.parentElement!)).toEqual(OPEN)
  expect(clipBoxOf(el.parentElement!, document.documentElement, { own: true })).toEqual(CLIPPED)
  expect(clipBoxOf(el, el.parentElement!)).toEqual(OPEN)
})

test("fixed・absolute の物は、位置を決める箱でない祖先では切らない", () => {
  expect(clipBoxOf(inBox("position: fixed"))).toEqual(OPEN)
  expect(clipBoxOf(inBox("position: absolute", "position: static"))).toEqual(OPEN)
  expect(clipBoxOf(inBox("position: absolute", "position: relative"))).toEqual(CLIPPED)
  expect(clipBoxOf(inBox("position: fixed", "transform: scale(2)"))).toEqual(CLIPPED)
  expect(clipBoxOf(inBox("position: fixed", "translate: 10px"))).toEqual(CLIPPED)
})

test("箱を持たない祖先（inline・contents）では切らない", () => {
  expect(clipBoxOf(inBox("", "display: inline"))).toEqual(OPEN)
  expect(clipBoxOf(inBox("", "display: contents"))).toEqual(OPEN)
})

test("モーダルのダイアログとその中の物は、位置を決める箱になる祖先でも切らない。モーダルでなければ切る", () => {
  const modalIn = (modal: boolean) => {
    const box = inBox("", "transform: scale(2)").parentElement!
    const dialog = document.createElement("dialog")
    dialog.style.position = "fixed"
    Object.defineProperty(dialog, "matches", { value: (selector: string) => modal && selector === ":modal" })
    const field = document.createElement("input")
    dialog.append(field)
    box.append(dialog)
    return { dialog, field }
  }
  const modal = modalIn(true)
  expect(clipBoxOf(modal.field)).toEqual(OPEN)
  expect(clipBoxOf(modal.dialog)).toEqual(OPEN)
  const docked = modalIn(false)
  expect(clipBoxOf(docked.field)).toEqual(CLIPPED)
  expect(clipBoxOf(docked.dialog)).toEqual(CLIPPED)
})
