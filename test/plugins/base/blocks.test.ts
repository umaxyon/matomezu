// ブロックの並び（base の text/blocks.ts）: ブロックを上から並べ、間に区切り線を引き、中の幅と高さに収める
import { expect, test } from "bun:test"
import {
  BLOCK_RULE,
  BlockSchema,
  blockColumn,
  blockSides,
  blocksHeight,
  blocksLabel,
  blocksLayout,
  blocksPlaceWidth,
  blockWidthAfter,
} from "../../../web/src/plugins/base/text/blocks"
import { FULL_WIDTH } from "../../../web/src/plugins/base/text/caption-body"
import { EMPTY_LINE, PLAIN_HEAD, plainOf, richWidth, wrapRich } from "../../../web/src/plugins/base/text/rich"
import { textWidth } from "../../../web/src/plugins/base/text/text"
import { TEXT_LOOK as L, PLACE_CAPTION } from "../../../web/src/plugins/base/text/text-fields"

const INNER = 144 // 中の幅
const LEAST = 50 // 列の一番狭い幅
const LONG = "あ".repeat(100)
const b = (id: string, text: string, align: "left" | "center" | "right" = "left", width?: number) => ({
  id,
  text,
  align,
  width,
})

test("ブロックはどれも列の幅で折り返し、間に区切り線を引く。高さは行と区切り線の和", () => {
  const blocks = [b("a", "見出しが長くて一行に入らないときも折り返して全部見せる"), b("b", LONG)]
  const laid = blocksLayout(blocks, INNER, LEAST)
  const a = wrapRich(blocks[0]?.text ?? "", INNER, L.body, "rich").length
  const body = wrapRich(LONG, INNER, L.body, "rich").length
  expect(a).toBeGreaterThan(1)
  expect(laid.blocks.map(x => x.lines.length)).toEqual([a, body])
  expect(laid.rules).toEqual([a * L.line])
  expect(laid.blocks[1]?.y).toBe(a * L.line + BLOCK_RULE)
  expect(laid.height).toBe((a + body) * L.line + BLOCK_RULE)
  expect(blocksHeight(blocks, INNER, LEAST)).toBe(laid.height)
  expect(laid.blocks.map(x => x.lines.map(plainOf).join("")).join("")).toBe(blocks[0]?.text + LONG)
})

test("高さに収まらない分は、切れたブロックの最後の行に … を付け、そのあとのブロックと区切り線は出さない。全部は出ないブロックは切れたものと出さないもの", () => {
  const blocks = [b("a", LONG), b("b", "あと")]
  const laid = blocksLayout(blocks, INNER, LEAST, 3 * L.line + 5)
  expect(laid.blocks.map(x => x.id)).toEqual(["a"])
  expect(laid.blocks[0]?.lines.length).toBe(3)
  expect(plainOf(laid.blocks[0]?.lines[2] ?? EMPTY_LINE).endsWith("…")).toBe(true)
  expect(laid.rules).toEqual([])
  expect(laid.truncated).toEqual(["a", "b"])
  // 区切り線の下に 1 行も入らなければ、次のブロックも区切り線も出さない
  const short = [b("a", "上"), b("b", "下")]
  expect(blocksLayout(short, INNER, LEAST, L.line + BLOCK_RULE + L.line - 1).blocks.map(x => x.id)).toEqual(["a"])
  expect(blocksLayout(short, INNER, LEAST, L.line + BLOCK_RULE + L.line - 1).truncated).toEqual(["b"])
  expect(blocksLayout(short, INNER, LEAST, L.line + BLOCK_RULE + L.line).rules).toEqual([L.line])
})

test("列は幅を書けばその幅（一番狭い幅より狭くせず、中より広ければ中いっぱい）で、寄せの側に置く", () => {
  expect(blockColumn({ align: "left" }, INNER, LEAST)).toEqual({ x: 0, w: INNER })
  expect(blockColumn({ align: "left", width: 80 }, INNER, LEAST)).toEqual({ x: 0, w: 80 })
  expect(blockColumn({ align: "center", width: 80 }, INNER, LEAST)).toEqual({ x: 32, w: 80 })
  expect(blockColumn({ align: "right", width: 80 }, INNER, LEAST)).toEqual({ x: 64, w: 80 })
  expect(blockColumn({ align: "left", width: 10 }, INNER, LEAST)).toEqual({ x: 0, w: LEAST })
  expect(blockColumn({ align: "left", width: 900 }, INNER, LEAST)).toEqual({ x: 0, w: INNER })
})

test("1 行のブロックは列に収まらない分を … で切った 1 行で、そのあとのブロックも並べる（全部は出ないのは切ったブロックだけ）。改行は空白にして描き、記号は行をまたいで対にならない", () => {
  const blocks = [
    { ...b("a", LONG), lines: "single" as const },
    b("b", "あと"),
    { ...b("c", "上\n下"), lines: "single" as const },
    { ...b("d", "**上\n下**"), lines: "single" as const },
  ]
  const laid = blocksLayout(blocks, INNER, LEAST)
  expect(laid.blocks.map(x => [x.id, x.lines.length])).toEqual([
    ["a", 1],
    ["b", 1],
    ["c", 1],
    ["d", 1],
  ])
  expect(plainOf(laid.blocks[0]?.lines[0] ?? EMPTY_LINE).endsWith("…")).toBe(true)
  expect(plainOf(laid.blocks[2]?.lines[0] ?? EMPTY_LINE)).toBe("上 下")
  expect(laid.blocks[3]?.lines[0]?.runs).toEqual([{ text: "**上 下**", bold: false, marker: false, color: null }])
  expect(laid.height).toBe(4 * L.line + 3 * BLOCK_RULE)
  expect(laid.truncated).toEqual(["a"])
})

test("書いている間の空のブロックは空の行 1 つぶんの高さを取る", () => {
  const laid = blocksLayout([b("a", "上"), b("b", "")], INNER, LEAST)
  expect(laid.blocks[1]?.lines).toEqual([EMPTY_LINE])
  expect(laid.height).toBe(2 * L.line + BLOCK_RULE)
  expect(blocksLayout([], INNER, LEAST).height).toBe(0)
})

test("名前は最初の空白だけでないブロックの、最初の空白だけでない行（装飾の記号は外す）", () => {
  expect(blocksLabel([b("a", "  \n**太い**名前\n二行目"), b("b", "次")])).toBe("太い名前")
  expect(blocksLabel([b("a", " "), b("b", "\n次")])).toBe("次")
  expect(blocksLabel([])).toBe("")
})

test("置いたときの幅は、最初のブロックの最初の行が 20 字まで見える幅（太字は太字の幅）", () => {
  expect(blocksPlaceWidth([])).toBe(0)
  expect(blocksPlaceWidth([b("a", "短い\n二行目はかぞえない")])).toBe(Math.ceil(textWidth("短い", L.body)))
  const long = "い".repeat(PLACE_CAPTION + 10)
  expect(blocksPlaceWidth([b("a", long)])).toBe(Math.ceil(textWidth("い".repeat(PLACE_CAPTION), L.body)))
  const bold = blocksPlaceWidth([b("a", "**太字**")])
  expect(bold).toBe(
    Math.ceil(
      richWidth({ head: PLAIN_HEAD, runs: [{ text: "太字", bold: true, marker: false, color: null }] }, L.body),
    ),
  )
  expect(bold).toBeGreaterThanOrEqual(Math.ceil(textWidth("太字", L.body)))
})

test("データのブロックは文字を空にできず、寄せの既定は左", () => {
  expect(BlockSchema.safeParse({ id: "a", text: "" }).success).toBe(false)
  expect(BlockSchema.parse({ id: "a", text: "x" })).toEqual({ id: "a", text: "x", align: "left" })
  // 1 行のブロックも改行を持てる（見せ方だけが 1 行）
  expect(BlockSchema.safeParse({ id: "a", text: "x\ny", lines: "single" }).success).toBe(true)
})

test("列の端をつかんで動かすと幅が変わる。中央寄せは両側が縮み、中いっぱいになれば幅を消す", () => {
  expect(blockSides("left")).toEqual(["right"])
  expect(blockSides("right")).toEqual(["left"])
  expect(blockSides("center")).toEqual(["left", "right"])
  expect(blockWidthAfter({ align: "left" }, INNER, LEAST, "right", -44)).toBe(100)
  expect(blockWidthAfter({ align: "center" }, INNER, LEAST, "right", -22)).toBe(100)
  expect(blockWidthAfter({ align: "right", width: 100 }, INNER, LEAST, "left", -200)).toBe(FULL_WIDTH)
  expect(blockWidthAfter({ align: "left", width: 100 }, INNER, LEAST, "right", -200)).toBe(LEAST)
})

test("置いたときの幅は、1 行のブロックなら改行を空白でつないだ行で測り、折り返すブロックなら最初の行で測る", () => {
  const text = "上の行\n下の行"
  expect(blocksPlaceWidth([{ id: "a", text, align: "left", lines: "single" }])).toBe(
    Math.ceil(textWidth("上の行 下の行", L.body)),
  )
  expect(blocksPlaceWidth([{ id: "a", text, align: "left" }])).toBe(Math.ceil(textWidth("上の行", L.body)))
})
