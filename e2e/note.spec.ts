import { drawingPage, testBook } from "../test/lineup"
import { expect, joinedAiAuth, type Locator, type Page, test } from "./fixtures"
import { aiPerform, aiView, fullIds, joinedAiIn, userPerform } from "./helpers/ai"
import { browserMenuStopped } from "./helpers/browser-menu"
import { afterFrames } from "./helpers/frames"
import { addList, addRow } from "./helpers/list"
import { addPage } from "./helpers/new-book"
import {
  chooseRecipient,
  directTab,
  noteStand,
  noteText,
  openTell,
  pasteNoteImage,
  pointOut,
  removeOnRead,
  tellStand,
  writeNote,
} from "./helpers/note"
import { addBox, items, settled } from "./helpers/paper"
import { backToBook, openSettings, settingsDialog } from "./helpers/settings"
import { splitWith } from "./helpers/split"
import { storedRecordTable } from "./helpers/stored"
import { switchTool } from "./helpers/tool-picker"
import { bookScreenUrl, openFirstBook } from "./helpers/url"

// ページタブを押し、マウスを紙へ戻す（タブの上に残すと、フッタメニューが上がったままで道具の輪を隠す）
const toPage = async (page: Page, name: string) => {
  await page.getByRole("tab", { name }).click()
  await page.mouse.move(640, 300)
}

// 伝言の吹き出し・付けた伝言のスタンド・たたんだ伝言の絵
const notesShown = (page: Page) =>
  page.getByRole("group", { name: "伝言", exact: true }).or(page.locator("button[data-note]"))

test("箱の右クリックの「AIに伝える」で箱のそばにスタンドが出て、書いて「伝言」で付けると文の始めだけの吹き出しで出る。押すとそばのスタンドに出て、文を直して「再送」できる。消すと無くなる", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await openTell(page, box)
  const text = noteText(tellStand(page))
  await expect(text).toBeFocused()
  await expect(text).toHaveAttribute("placeholder", "AI に伝えることを書く…\nスクショも貼れます")
  // スタンドは箱の右
  const b = (await box.locator("[data-block]").boundingBox())! // 箱の中の字を押したので、付ける先はブロック
  expect((await tellStand(page).boundingBox())!.x).toBeGreaterThanOrEqual(b.x + b.width - 1)
  // 文が空の間は「示す」だけ押せ、書くと「伝言」だけ押せる
  const point = tellStand(page).getByRole("button", { name: "示す", exact: true })
  const send = tellStand(page).getByRole("button", { name: "伝言", exact: true })
  await expect(point).toBeEnabled()
  await expect(send).toBeDisabled()
  await text.fill("ここを直してほしい、二行目まで読んでから\n三行目")
  await expect(point).toBeDisabled()
  await expect(send).toBeEnabled()
  await send.click()
  await expect(tellStand(page)).toHaveCount(0)

  // 吹き出しは文の始めの 20 字と …
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toHaveText("ここを直してほしい、二行目まで読んでから…")
  await bubble.click()
  const field = noteText(noteStand(page))
  await expect(field).toHaveValue("ここを直してほしい、二行目まで読んでから\n三行目")
  const save = noteStand(page).getByRole("button", { name: "再送" })
  await expect(save).toBeDisabled()
  await field.fill("短く")
  await save.click()
  await expect(noteStand(page)).toHaveCount(0)
  await expect(bubble).toHaveText("短く")
  await bubble.click()
  await noteStand(page).getByRole("button", { name: "消す" }).click()
  await expect(notesShown(page)).toHaveCount(0)
})

test("文が伝言の上限を超えている間だけ、字の数と超えた数が出て、伝言も再送も押せない", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await openTell(page, items(page).filter({ hasText: "一" }))
  const full = "あ".repeat(2000)
  const over = (stand: Locator) => stand.getByText("2,003 / 2,000 字・3 字超えています")
  const send = tellStand(page).getByRole("button", { name: "伝言", exact: true })
  await noteText(tellStand(page)).fill(`${full}いいい`)
  await expect(over(tellStand(page))).toBeVisible()
  await expect(send).toBeDisabled()
  await noteText(tellStand(page)).fill(full)
  await expect(over(tellStand(page))).toHaveCount(0)
  await send.click()
  await expect(tellStand(page)).toHaveCount(0)

  await page.getByRole("button", { name: "伝言を開く" }).click()
  await noteText(noteStand(page)).fill(`${full}いいい`)
  await expect(over(noteStand(page))).toBeVisible()
  await expect(noteStand(page).getByRole("button", { name: "再送" })).toBeDisabled()
})

test("スタンドの文のテキストFormに画像を貼ると縮めた絵で添わり、伝言で付けると吹き出しに画像の数が出る。開き直すと絵が見え、外して再送すると数が消える", {
  tag: "@chromium",
}, async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await openTell(page, items(page).filter({ hasText: "一" }))
  const text = noteText(tellStand(page))
  await text.fill("この画面を見て")
  await pasteNoteImage(tellStand(page))
  // 貼っても文は消えない
  await expect(text).toHaveValue("この画面を見て")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)

  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toHaveText("この画面を見て🖼 1")
  await bubble.click()
  const thumbs = noteStand(page).getByRole("list", { name: "画像" }).getByRole("listitem")
  await expect(thumbs).toHaveCount(1)
  await page.screenshot({ path: "e2e/.results/note-images.png" })
  // 画像を大きく見て、その上を押しても Escape で閉じても、直していない伝言のスタンドは開いたまま
  await noteStand(page).getByRole("button", { name: "画像 1 を大きく見る" }).click()
  const large = page.getByRole("dialog", { name: "画像 1 / 1" })
  await large.locator("img").click()
  await expect(large).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(large).toHaveCount(0)
  await expect(thumbs).toHaveCount(1)
  await noteStand(page).getByRole("button", { name: "画像 1 を外す" }).click()
  await expect(thumbs).toHaveCount(0)
  await noteStand(page).getByRole("button", { name: "再送" }).click()
  await expect(noteStand(page)).toHaveCount(0)
  await expect(bubble).toHaveText("この画面を見て")
})

test("スタンドに添えた窓より大きい画像を、押して元の大きさにし、もう一度押して全体に戻したあとも、Escape は画像だけを閉じ、書きかけが残る", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await openTell(page, items(page).filter({ hasText: "一" }))
  const stand = tellStand(page)
  await noteText(stand).fill("この画面を見て")
  const chooser = page.waitForEvent("filechooser")
  await stand.getByRole("button", { name: "添付＋" }).click()
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="2000"><rect width="3000" height="2000" fill="#9cf"/></svg>`
  await (await chooser).setFiles([{ name: "big.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) }])
  await stand.getByRole("button", { name: "画像 1 を大きく見る" }).click()
  const large = page.getByRole("dialog", { name: "画像 1 / 1" })
  await large.locator("img").click()
  await expect(large.getByRole("button", { name: "全体を見る" })).toBeVisible()
  await large.locator("img").click()
  await expect(large.getByRole("button", { name: "元の大きさ" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(large).toHaveCount(0)
  await expect(noteText(stand)).toHaveValue("この画面を見て")
  await expect(stand.getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
})

test("「読んだら消す」は開くとオンで、文が空の間は押せない。付けた伝言のスタンドで外し・付け直せ、オンの伝言は AI が読むと消える", async ({
  page,
}) => {
  await page.clock.install()
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await page.bringToFront()
  const {
    entry: { id: book },
    page: shown,
  } = (await aiView(page, ai)) as {
    entry: { id: string }
    page: string
  }
  const stored = async () =>
    (
      (await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json()).annotations as {
        id: string
        props: { removeOnRead: boolean }
      }[]
    )[0]
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  const was = await openTell(page, box)
  const check = removeOnRead(tellStand(page))
  await expect(check).toBeChecked()
  await expect(check).toBeDisabled()
  await noteText(tellStand(page)).fill("読んだら消して")
  await expect(check).toBeEnabled()
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await switchTool(page, was)
  expect((await stored())?.props.removeOnRead).toBe(true)
  // 付けた伝言のスタンドで外すと、すぐ変わる。付け直せる
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await bubble.click()
  const editing = removeOnRead(noteStand(page))
  await expect(editing).toBeChecked()
  await editing.uncheck()
  await expect.poll(async () => (await stored())?.props.removeOnRead).toBe(false)
  await editing.check()
  await expect.poll(async () => (await stored())?.props.removeOnRead).toBe(true)
  await page.keyboard.press("Escape")
  await expect(noteStand(page)).toHaveCount(0)
  // AI が読むと既読の知らせが出て、期限を見直すと消える
  const note = (await stored())!.id
  await aiPerform(page, { action: "@matomezu/base:note-read", args: { note }, on: { page: shown } }, ai)
  await expect(page.getByRole("status").filter({ hasText: "AIが伝言を読みました" })).toBeVisible()
  await page.clock.runFor(61_000)
  await expect(notesShown(page)).toHaveCount(0)
})

test("スタンドの文のテキストFormで Ctrl+Enter（Mac は Cmd+Enter）を押すと、書いていれば付け、付けた伝言は文を変えていれば再送する", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await openTell(page, items(page).filter({ hasText: "一" }))
  const text = noteText(tellStand(page))
  await text.press("ControlOrMeta+Enter") // 書いていない間は送らない
  await expect(tellStand(page)).toHaveCount(1)
  await text.fill("キーで付ける")
  await text.press("ControlOrMeta+Enter")
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toHaveText("キーで付ける")
  await bubble.click()
  const field = noteText(noteStand(page))
  await field.press("ControlOrMeta+Enter") // 変えていない間は送らない
  await expect(noteStand(page)).toHaveCount(1)
  await field.fill("キーで再送")
  await field.press("ControlOrMeta+Enter")
  await expect(noteStand(page)).toHaveCount(0)
  await expect(bubble).toHaveText("キーで再送")
})
test("送り先の並びは参加中の AI のワークルームの名前で、選んだ送り先に伝言が付き、その AI だけが既読にできる", async ({
  page,
}) => {
  await openFirstBook(page)
  const east = await joinedAiIn(page, "東の部屋")
  const west = await joinedAiIn(page, "西の部屋", "@matomezu/base:bird-kind-suzume")
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await openTell(page, box)
  await directTab(page)
  const recipients = tellStand(page).getByRole("group", { name: "送り先", exact: true })
  await expect(recipients.getByRole("radio")).toHaveCount(3) // テストの用意の口の AI（e2e）と、2 つ
  await expect(recipients).toContainText("東の部屋")
  await expect(recipients).toContainText("西の部屋")
  await page.keyboard.press("Escape")
  await writeNote(page, box, "西へ", "西の部屋", true)
  const view = (await (await page.request.get("/api/ai/view", { headers: west })).json()) as {
    entry: { id: string }
    page: string
  }
  const notes = (
    await fullIds(page, await (await page.request.get(`/api/ai/books/${view.entry.id}`, { headers: west })).json())
  ).annotations as { id: string; props: { workroom: string; text: string } }[]
  const rooms = await storedRecordTable<{ name: string }>(page.request, "@matomezu/base:workroom")
  expect(notes).toHaveLength(1)
  expect(rooms[notes[0]!.props.workroom]?.name).toBe("西の部屋")
  const read = (headers: Record<string, string>) =>
    aiPerform(
      page,
      { action: "@matomezu/base:note-read", args: { note: notes[0]!.id }, on: { page: view.page } },
      headers,
    )
  expect(await read(east)).toMatchObject({ ok: false })
  expect(await read(west)).toMatchObject({ ok: true })
})

test("付けた伝言は、吹き出しの頭に送り先の鳥の顔（乗せると送り先の名前）を出し、開くと送り先を読むだけの 1 行で出す。次に「AIに伝える」を開くと、前に付けた送り先を選んである", async ({
  page,
}) => {
  await openFirstBook(page)
  await joinedAiIn(page, "東の部屋")
  await joinedAiIn(page, "西の部屋", "@matomezu/base:bird-kind-suzume")
  await addBox(page, 200, 150, "一")
  await addBox(page, 200, 400, "二")
  const one = items(page).filter({ hasText: "一" })
  await writeNote(page, one, "西へ", "西の部屋")
  await expect(page.getByTitle("西の部屋への伝言")).toBeVisible()
  await page.getByRole("button", { name: "伝言を開く" }).click()
  const line = noteStand(page).locator("[data-note-recipient]")
  await expect(line).toHaveText(/送り先\s*西の部屋/)
  await expect(noteStand(page).getByRole("radio")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await openTell(page, items(page).filter({ hasText: "二" }))
  await directTab(page)
  await expect(
    tellStand(page).getByRole("group", { name: "送り先", exact: true }).getByRole("radio", { name: "西の部屋" }),
  ).toBeChecked()
})

test("吹き出しの文が折り返しても、2 行目は鳥の顔の下に回らず 1 行目の文字の頭にそろう", async ({ page }) => {
  await openFirstBook(page)
  await joinedAiIn(page, "東の部屋")
  await addBox(page, 200, 150, "一")
  await writeNote(page, items(page).filter({ hasText: "一" }), "ふさわしいチケットをここに入れて下さい", "東の部屋")
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  const face = (await bubble.getByTitle("東の部屋への伝言").boundingBox())!
  // 文の各行の箱（折り返した行も）
  const rects = await bubble.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el.querySelector("[data-note-bubble-text]")!)
    return [...range.getClientRects()].map(r => ({ x: r.x, y: r.y }))
  })
  expect(new Set(rects.map(r => Math.round(r.y))).size).toBeGreaterThanOrEqual(2) // 折り返している
  for (const r of rects) expect(r.x).toBeGreaterThanOrEqual(face.x + face.width)
})

test("スタンドで選んでいる送り先の鳥が付ける先の上の辺に乗り、選び直すと鳥が替わる。「示す」で付けるとその送り先のマークの鳥だけが残り、「伝言」で付けたときと閉じたときは鳥が消える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await joinedAiIn(page, "東の部屋")
  await joinedAiIn(page, "西の部屋", "@matomezu/base:bird-kind-suzume")
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  const birdFor = (name: string) =>
    page.getByRole("group", { name: `${name}への伝言`, exact: true }).locator("[data-recipient-bird]")
  const birds = page.locator("[data-recipient-bird]")
  await openTell(page, box)
  await expect(birds).toHaveCount(1)
  await chooseRecipient(page, "東の部屋")
  await expect(birdFor("東の部屋")).toHaveCount(1)
  // 足元は、付ける先（箱の中の字を押すと、そのブロック）の上の辺のあたり
  const b = (await box.locator("[data-block]").boundingBox())!
  const w = (await birdFor("東の部屋").boundingBox())!
  expect(Math.abs(w.y + w.height - b.y)).toBeLessThan(12)
  await chooseRecipient(page, "西の部屋")
  await expect(birdFor("西の部屋")).toHaveCount(1)
  await expect(birds).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(birds).toHaveCount(0)
  await pointOut(page, box, "西の部屋")
  await expect(birds).toHaveCount(0)
  await expect(page.getByRole("button", { name: "西の部屋へのマーク" })).toHaveCount(1)
  await writeNote(page, box, "西へ", "東の部屋")
  await expect(birds).toHaveCount(0)
})

test("スタンドを開いている間に送り先の AI がいなくなると、知らせを出し、示すも伝言も押せない", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  const ai = await joinedAiIn(page, "去る部屋")
  // 参加中の AI は「去る部屋」の 1 人だけ（テストの用意の口の AI は参加させない）
  await switchTool(page, "@matomezu/base:bird")
  await box.click()
  await noteText(tellStand(page)).fill("書きかけ")
  const left = await userPerform(
    page,
    "@matomezu/base:participant-remove",
    {},
    { record: ai["X-Matomezu-Participant"] },
  )
  expect(left).toMatchObject({ ok: true })
  await expect(tellStand(page).getByRole("status")).toHaveText(/AI がいません|空室です/)
  await expect(tellStand(page).getByRole("button", { name: "示す", exact: true })).toBeDisabled()
  await expect(tellStand(page).getByRole("button", { name: "伝言", exact: true })).toBeDisabled()
})

test("書いている間は Esc で付けずに閉じ、開き直すと書きかけは残っていない", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await openTell(page, box)
  await noteText(tellStand(page)).fill("やめる")
  await noteText(tellStand(page)).press("Escape")
  await expect(tellStand(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveCount(0)
  await openTell(page, box)
  await expect(noteText(tellStand(page))).toHaveValue("")
})

test("書きかけのまま窓を読み直し、同じ箱でスタンドを開き直すと、文が戻って送り先も選ばれていて、そのまま付けられる", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await openTell(page, box)
  await noteText(tellStand(page)).fill("書きかけ")
  await page.reload()
  await openTell(page, box)
  await expect(noteText(tellStand(page))).toHaveValue("書きかけ")
  await directTab(page)
  const recipients = tellStand(page).getByRole("group", { name: "送り先", exact: true })
  await expect(recipients.getByRole("radio", { checked: true })).toHaveCount(1)
  await expect(noteText(tellStand(page))).toHaveValue("書きかけ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveText("書きかけ")
})

test("書きかけのまま別のページへ移って窓を読み直しても、元のページの同じ箱でスタンドを開き直すと文が戻る", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await addPage(page)
  await toPage(page, "ページ 1")
  await openTell(page, box)
  await noteText(tellStand(page)).fill("書きかけ")
  await toPage(page, "ページ 2")
  await expect(tellStand(page)).toHaveCount(0)
  await page.reload()
  await expect(box).toHaveCount(0)
  await toPage(page, "ページ 1")
  await openTell(page, box)
  await expect(noteText(tellStand(page))).toHaveValue("書きかけ")
})

test("書きかけのまま窓を読み直し、覚えた送り先が空室のまま開き直すと、文は戻り、空室でない送り先が選ばれる。選び直した空室はそのまま", async ({
  page,
}) => {
  await openFirstBook(page)
  await addPage(page)
  await addBox(page, 200, 150, "二")
  await toPage(page, "ページ 1")
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await openTell(page, box)
  await noteText(tellStand(page)).fill("書きかけ")
  expect(
    await userPerform(page, "@matomezu/base:workroom-add", {
      name: "空き部屋",
      bird: "@matomezu/base:bird-kind-suzume",
    }),
  ).toMatchObject({ ok: true })
  await page.reload()
  // 書きかけの無いページで空室を選んで閉じると、空室を送り先に覚える（書きかけはページごとに預かる）
  await toPage(page, "ページ 2")
  await openTell(page, items(page).filter({ hasText: "二" }))
  await chooseRecipient(page, "空き部屋")
  await page.keyboard.press("Escape")
  await expect(tellStand(page)).toHaveCount(0)
  await toPage(page, "ページ 1")
  await openTell(page, box)
  await expect(noteText(tellStand(page))).toHaveValue("書きかけ")
  const recipients = tellStand(page).getByRole("group", { name: "送り先", exact: true })
  await expect(recipients.getByRole("radio", { checked: true })).toHaveAccessibleName(/^e2e/)
  await expect(tellStand(page).getByRole("button", { name: "伝言", exact: true })).toBeEnabled()
  await chooseRecipient(page, "空き部屋")
  await noteText(tellStand(page)).fill("書きかけの続き")
  await expect(recipients.getByRole("radio", { checked: true })).toHaveAccessibleName(/^空き部屋/)
})

test("書きかけのまま付ける先の箱をドラッグすると、箱が動き、スタンドも付いて動き、書きかけは残る", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  const was = await openTell(page, box)
  await noteText(tellStand(page)).fill("書きかけ")
  await switchTool(page, was) // 動かすのは選択の道具で（書きかけがあるので、輪を押してもスタンドは閉じない）
  const before = (await box.boundingBox())!
  const standBefore = (await tellStand(page).boundingBox())!
  await page.mouse.move(before.x + 10, before.y + 10)
  await page.mouse.down()
  await page.mouse.move(before.x + 60, before.y + 110, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await box.boundingBox())!.y).toBeGreaterThan(before.y + 50)
  const after = (await box.boundingBox())!
  const standAfter = (await tellStand(page).boundingBox())!
  expect(standAfter.x - standBefore.x).toBeCloseTo(after.x - before.x, 0)
  expect(standAfter.y - standBefore.y).toBeCloseTo(after.y - before.y, 0)
  await expect(noteText(tellStand(page))).toHaveValue("書きかけ")
})

test("スタンドの外を押すと、書きかけが無ければ閉じ、あれば閉じない", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await openTell(page, box)
  await page.mouse.click(paper.x + 30, paper.y + 500)
  await expect(tellStand(page)).toHaveCount(0)
  await openTell(page, box)
  await noteText(tellStand(page)).fill("書きかけ")
  await page.mouse.click(paper.x + 30, paper.y + 500)
  await expect(tellStand(page)).toBeVisible()
  await expect(noteText(tellStand(page))).toHaveValue("書きかけ")
})

test("伝言の吹き出しと、たたんだ伝言の角の絵の右クリックでは、ブラウザのメニューも紙のメニューも出さない", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await writeNote(page, items(page).filter({ hasText: "一" }), "右クリック")
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  expect(await browserMenuStopped(bubble)).toBe(true)
  await bubble.click({ button: "right" })
  await afterFrames(page)
  await expect(page.getByRole("menu")).toHaveCount(0)
  await bubble.click()
  await noteStand(page).getByRole("button", { name: "隠す" }).click()
  await expect(noteStand(page)).toHaveCount(0)
  const folded = page.locator("button[data-note]")
  await expect(folded).toHaveCount(1)
  expect(await browserMenuStopped(folded)).toBe(true)
  await folded.click({ button: "right" })
  await afterFrames(page)
  await expect(page.getByRole("menu")).toHaveCount(0)
})

test("吹き出しに乗せると上に「隠す」が出て、はいで角の伝言の絵になる。絵に乗せると「表示」「消す」が出て、表示で吹き出しに戻り、消すで無くなる", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await writeNote(page, items(page).filter({ hasText: "一" }), "隠す")
  const bubble = page.getByRole("group", { name: "伝言", exact: true }).getByRole("button", { name: "伝言を開く" })
  await bubble.hover()
  const hide = page.getByRole("group", { name: "隠す" })
  await expect(hide).toBeVisible()
  // 右端を吹き出しの右端にそろえ、吹き出しの上に出す
  const b = (await bubble.boundingBox())!
  const h = (await hide.boundingBox())!
  expect(h.y + h.height).toBeLessThanOrEqual(b.y)
  expect(Math.abs(h.x + h.width - (b.x + b.width))).toBeLessThan(12)
  await hide.getByRole("button", { name: "はい" }).click()
  await expect(bubble).toHaveCount(0)
  const folded = page.locator("button[data-note]")
  await expect(folded).toHaveCount(1)

  await folded.hover()
  await page.getByRole("group", { name: "表示" }).getByRole("button", { name: "はい" }).click()
  await expect(bubble).toBeVisible()
  await expect(folded).toHaveCount(0)

  await bubble.hover()
  await page.getByRole("group", { name: "隠す" }).getByRole("button", { name: "はい" }).click()
  await folded.hover()
  await page.getByRole("group", { name: "消す" }).getByRole("button", { name: "はい" }).click()
  await expect(notesShown(page)).toHaveCount(0)
})

test("吹き出しは右に入らなくても左に回さず、物にも重ねない。尾の先は物の右の端のまま、画面の右の端に押されて幅が縮む。縮めきれなければ縁のマークポインタになり、押すと箱が見えて吹き出しに戻る", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await writeNote(page, box, "右の端")
  const bubble = page.getByRole("group", { name: "伝言", exact: true }).getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toBeVisible()
  const stage = page.locator("[data-stage]")
  // 窓の幅を変えて、箱の右の辺からステージの右の端までを room にする（ステージは窓の幅に比例しないので、測って詰める。箱も動くので、合うまで繰り返す）
  const roomTo = async (room: number) => {
    await expect(async () => {
      const b = (await box.boundingBox())!
      const e = (await stage.boundingBox())!
      const over = Math.round(e.x + e.width - (b.x + b.width) - room)
      if (Math.abs(over) > 2) {
        const v = page.viewportSize()!
        await page.setViewportSize({ width: v.width - over, height: v.height })
      }
      expect(Math.abs(over)).toBeLessThanOrEqual(2)
    }).toPass()
  }
  // 箱の右に吹き出しが入らない（180px より狭い）: 吹き出しの左の端は箱の右のまま、右の端が画面の右の端に押されて縮む
  await roomTo(130)
  await expect
    .poll(async () => {
      const r = (await bubble.boundingBox())!
      const e = (await stage.boundingBox())!
      return Math.round(e.x + e.width - (r.x + r.width))
    })
    .toBeLessThanOrEqual(6)
  const r = (await bubble.boundingBox())!
  const nb = (await box.locator("[data-block]").boundingBox())! // 箱の中の字を押して付けたので、付ける先はブロック
  expect(r.width).toBeLessThan(180)
  expect(r.x).toBeGreaterThanOrEqual(nb.x + nb.width)
  // 尾の先は箱の右の端に届く（箱の上に伸びて重ならない）
  const tail = (await bubble.locator("svg").first().boundingBox())!
  expect(tail.x).toBeLessThan(r.x)
  expect(tail.x).toBeGreaterThanOrEqual(nb.x + nb.width - 8)

  // いちばん細い吹き出しより狭くすると、縁のマークポインタになる
  await roomTo(60)
  const pointer = page.getByRole("button", { name: "一を見せる" })
  await expect(pointer).toHaveCount(1)
  await expect(bubble).toHaveCount(0)
  await pointer.click()
  await expect(bubble).toBeVisible()
  await expect(pointer).toHaveCount(0)
})

test("リストの行に付けた伝言の吹き出しは、リストの幅を変えると行の右に付いて動く", async ({ page }) => {
  await openFirstBook(page)
  const list = await addList(page, "多い")
  await addRow(page, list, "行 1")
  await writeNote(page, list.getByRole("listitem").first(), "見て")
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  const row = list.getByRole("listitem").first()
  const beside = async () => {
    const b = (await bubble.boundingBox())!
    const r = (await row.boundingBox())!
    return b.x - (r.x + r.width)
  }
  const gap = await beside()
  await list.getByText("多い").first().click()
  const grip = (await list.locator('[data-grip="right"]').boundingBox())!
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2 + 120, grip.y + grip.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await row.boundingBox())!.width).toBeGreaterThan(200)
  await expect.poll(async () => Math.abs((await beside()) - gap)).toBeLessThan(2)
})

test("分けたステージの境目を左へドラッグして左のステージを狭めると、伝言の吹き出しは右の端に押されて縮み、入らなくなると縁のマークポインタになる。戻すと吹き出しに戻る", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 700 })
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await writeNote(page, box, "境目に押される")
  await splitWith(page, "画面の構成")
  const bubble = page.getByRole("group", { name: "伝言", exact: true }).getByRole("button", { name: "伝言を開く" })
  const pointer = page.getByRole("button", { name: "一を見せる" })
  await expect(bubble).toBeVisible()
  const full = (await bubble.boundingBox())!.width
  const divider = page.locator("[data-divider]")
  // 境目を、箱の右の端から dx の所へドラッグする
  const dragTo = async (dx: number) => {
    const d = (await divider.boundingBox())!
    const b = (await box.boundingBox())!
    await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width + dx, d.y + d.height / 2, { steps: 5 })
    await page.mouse.up()
  }
  await dragTo(120)
  await expect.poll(async () => (await bubble.boundingBox())?.width ?? 0).toBeLessThan(full)
  const b = (await box.locator("[data-block]").boundingBox())! // 箱の中の字を押して付けたので、付ける先はブロック
  expect((await bubble.boundingBox())!.x).toBeGreaterThanOrEqual(b.x + b.width)
  await dragTo(50)
  await expect(pointer).toHaveCount(1)
  await expect(bubble).toHaveCount(0)
  await divider.dblclick()
  await expect(bubble).toBeVisible()
  await expect(pointer).toHaveCount(0)
})

test("物がステージより広く、見せても吹き出しが入らない間は、縁のマークポインタを押すと伝言がスタンドに開く", async ({
  page,
}) => {
  // 右サイドパネルの開け閉めの動きを止め、ステージの幅が動かない所で拡大する（動きの間に拡大すると、広がったステージで吹き出しが入り、縁のマークポインタが出ない）
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 600, height: 600 })
  await openFirstBook(page)
  await addBox(page, 100, 150, "横に長い見出しの箱です、とても長い見出しの箱です")
  const box = items(page).filter({ hasText: "横に長い" })
  await writeNote(page, box, "広い物")
  const stage = page.locator("[data-stage]")
  const pointer = stage.locator("[data-mark-pointer]")
  // 箱の上で拡大して、箱の幅をステージの幅に近づける
  await expect(async () => {
    const b = (await box.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + 10)
    await page.keyboard.down("ControlOrMeta")
    await page.mouse.wheel(0, -100)
    await page.keyboard.up("ControlOrMeta")
    await expect(pointer).toHaveAccessibleName("伝言を開く", { timeout: 500 })
  }).toPass()
  // 拡大し終えて止まってから押す
  await settled(page, box)
  await expect(pointer).toHaveAccessibleName("伝言を開く")
  await pointer.click()
  await expect(noteText(noteStand(page))).toHaveValue("広い物")
})

test("読まれていない伝言は、箱の上の辺が画面の外に出ると、吹き出しが縁のマークポインタ（丸の中に伝言の絵）に替わり、押すと箱が見えて吹き出しに戻る。AI が読んだ伝言は縁に緑の丸のチェックを出す", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 900, height: 560 })
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await page.bringToFront()
  const {
    entry: { id: book },
    page: shown,
  } = (await aiView(page, ai)) as {
    entry: { id: string }
    page: string
  }
  await addBox(page, 200, 150, "一")
  await writeNote(page, items(page).filter({ hasText: "一" }), "読んで", undefined, true)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toHaveText("読んで")
  const stage = (await page.locator("[data-stage]").boundingBox())!
  const away = async () => {
    // ステージの下の縁に沿うボタンの並びに当たらない所で回す
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height - 80)
    await page.mouse.wheel(0, 300)
  }
  await away()
  const pointer = page.getByRole("button", { name: "一を見せる" })
  await expect(pointer).toHaveCount(1)
  await expect(bubble).toHaveCount(0)
  const s = (await pointer.boundingBox())!
  expect(s.width).toBe(24)
  expect(Math.abs(s.y - stage.y - 4)).toBeLessThan(2) // 画面の上の縁に付く
  await pointer.click()
  await expect(bubble).toHaveText("読んで")
  await expect(pointer).toHaveCount(0)
  // AI が読むと緑の丸のチェックに替わり、画面の外に出ても縁に出ない
  const note = (
    (await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json()).annotations as { id: string }[]
  )[0]!.id
  await aiPerform(page, { action: "@matomezu/base:note-read", args: { note }, on: { page: shown } }, ai)
  await expect(bubble).toHaveAttribute("data-read", "true")
  await away()
  // 縁には緑の丸のチェックのマークポインタ。押すと箱が見えて角のチェックに戻る
  const read = page.getByRole("button", { name: "一を見せる" })
  await expect(read).toHaveCount(1)
  await expect(read.locator("[data-read-check]")).toHaveCount(1)
  await expect(bubble).toHaveCount(0)
  await read.click()
  await expect(bubble).toHaveAttribute("data-read", "true")
  await expect(read).toHaveCount(0)
})

test("リストの行に付けた AI が読んだ伝言も、リストが画面の左の外に出ると、縁に緑の丸のチェックが残る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const ai = await joinedAiAuth()
  await page.setViewportSize({ width: 560, height: 480 })
  await openFirstBook(page)
  await page.bringToFront()
  const {
    entry: { id: book },
    page: shown,
  } = (await aiView(page, ai)) as {
    entry: { id: string }
    page: string
  }
  const list = await addList(page, "行のリスト")
  await addRow(page, list, "行 1")
  await writeNote(page, list.getByRole("listitem").first(), "読んで", undefined, true)
  const note = (
    (await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json()).annotations as { id: string }[]
  )[0]!.id
  await aiPerform(page, { action: "@matomezu/base:note-read", args: { note }, on: { page: shown } }, ai)
  const check = page.locator("[data-read-check]")
  await expect(check).toHaveCount(1)
  // 紙を左へずらして、リストを画面の左の外へ出す
  const stage = (await page.locator("[data-stage]").boundingBox())!
  await page.mouse.move(stage.x + stage.width - 20, stage.y + 60)
  await page.mouse.wheel(800, 0)
  await expect
    .poll(async () => {
      const l = (await list.boundingBox())!
      return l.x + l.width
    })
    .toBeLessThan(stage.x)
  const pointer = page.getByRole("button", { name: "行 1を見せる" })
  await expect(pointer).toHaveCount(1)
  await expect(pointer.locator("[data-read-check]")).toHaveCount(1)
  const p = (await pointer.boundingBox())!
  expect(Math.abs(p.x - stage.x - 4)).toBeLessThan(2) // 画面の左の縁に付く
})

async function foldNote(page: Page, target: ReturnType<typeof items>, text: string) {
  await writeNote(page, target, text, undefined, true)
  await page.getByRole("button", { name: "伝言を開く" }).filter({ hasText: text }).click()
  await noteStand(page).getByRole("button", { name: "隠す" }).click()
  await expect(noteStand(page)).toHaveCount(0)
}

test("物の角に 2 つ以上あれば、先頭の 2 つを重ねた絵にまとまり、乗せると広がる吹き出しから 1 つずつ選べ、選んだ伝言がそばのスタンドに開く", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await page.bringToFront()
  const {
    entry: { id: book },
    page: shown,
  } = (await aiView(page, ai)) as {
    entry: { id: string }
    page: string
  }
  await addBox(page, 200, 200, "二")
  const two = items(page).filter({ hasText: "二" })
  const notesOf = async () =>
    (await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json()).annotations as {
      id: string
      props: { text?: string; addedAt?: string; readAt?: string }
    }[]
  const readAll = async () => {
    const notes = await notesOf()
    for (const n of notes.filter(n => !n.props.readAt))
      await aiPerform(page, { action: "@matomezu/base:note-read", args: { note: n.id }, on: { page: shown } }, ai)
  }
  // 1 つだけなら、まとめずにその絵（既読のチェック）
  await writeNote(page, two, "古い", undefined, true)
  await readAll()
  await expect(page.locator("[data-read]")).toHaveCount(1)
  await expect(page.locator("[data-corner-count]")).toHaveCount(0)
  // 既読の伝言をもう 1 つと、たたんだ未読の伝言を足すと 3 つ
  await writeNote(page, two, "新しい", undefined, true)
  await readAll()
  await foldNote(page, two, "たたむ")
  const stack = page.getByRole("button", { name: "角の 3 件を見る" })
  await expect(stack).toBeVisible()
  await expect(page.locator("[data-read]")).toHaveCount(0)

  // 乗せると吹き出しが、右端を角にそろえて左へ広がり、たたんだ伝言・既読の伝言（新しい順）と並ぶ
  await stack.hover()
  const bubble = page.getByRole("group", { name: "角の物" })
  await expect(bubble.getByRole("button")).toHaveCount(3)
  const right = (b: { x: number; width: number }) => b.x + b.width
  expect(Math.abs(right((await bubble.boundingBox())!) - right((await stack.boundingBox())!))).toBeLessThan(1)

  await expect(bubble.getByRole("button").nth(0)).not.toHaveAttribute("data-read")
  await expect(bubble.locator("[data-read]")).toHaveCount(2)
  // 既読の伝言の並びは、常駐に残った付けた時点の新しい順（時計が戻ると、あとに付けた「新しい」が古い時点になる事がある）
  const read = (await notesOf())
    .filter(n => n.props.readAt)
    .sort((a, b) => (b.props.addedAt ?? "").localeCompare(a.props.addedAt ?? ""))
  const older = read.findIndex(n => n.props.text === "古い")
  // 古い既読の伝言を選ぶと、そばのスタンドにその伝言が出る。書き直していなければ、外を押すと閉じる
  await bubble.locator("[data-read]").nth(older).click()
  await expect(noteText(noteStand(page))).toHaveValue("古い")
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 30, paper.y + 500)
  await expect(noteStand(page)).toHaveCount(0)
})

test("角のまとめた絵は、押しても Enter でも開き、離れて少し経つか、ほかを押すと閉じる。上に入れば上に、入らなければ下に広がる。物が画面の外の間は縁の印が 1 つだけで、戻ると乗せて開く", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 900, height: 480 })
  await openFirstBook(page)
  await addBox(page, 200, 40, "上")
  await addBox(page, 200, 300, "下")
  for (const name of ["上", "下"]) {
    const box = items(page).filter({ hasText: name })
    await foldNote(page, box, `${name}の伝言一`)
    await foldNote(page, box, `${name}の伝言二`)
  }
  // 下の箱のそばにスタンドを出したときに、スタンドが入るよう紙がずれたので、読み直して紙のずれを初めに戻す
  await page.reload()
  const stacks = page.getByRole("button", { name: "角の 2 件を見る" })
  await expect(stacks).toHaveCount(2)
  const bubble = page.getByRole("group", { name: "角の物" })
  const lower = stacks.nth(1)

  // 押すと開き（乗せて開いていても閉じない）、ほかを押すと閉じる。下の物は上に広がる
  await lower.click()
  await expect(bubble).toBeVisible()
  expect((await bubble.boundingBox())!.y).toBeLessThan((await lower.boundingBox())!.y)
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 600, paper.y + 420)
  await expect(bubble).toHaveCount(0)
  // Enter でも開く。離れて少し経つと閉じる
  await lower.focus()
  await page.keyboard.press("Enter")
  await expect(bubble).toBeVisible()
  await lower.hover()
  await page.mouse.move(paper.x + 600, paper.y + 420)
  await expect(bubble).toBeVisible()
  await expect(bubble).toHaveCount(0)

  // 上の箱の上の辺を画面の上の端の近くまで寄せると、上に入らないので下に広がる
  const stage = (await page.locator("[data-stage]").boundingBox())!
  const upperBox = items(page).filter({ hasText: "上" }).locator("[data-block]") // 伝言を付けた、箱の中の字のブロック
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height - 80)
  for (let i = 0; i < 40 && (await upperBox.boundingBox())!.y - stage.y > 20; i++) await page.mouse.wheel(0, 10)
  await expect.poll(async () => (await upperBox.boundingBox())!.y - stage.y).toBeLessThan(21)
  expect((await upperBox.boundingBox())!.y).toBeGreaterThan(stage.y)
  const upper = stacks.first()
  await upper.hover()
  await expect(bubble).toBeVisible()
  expect((await bubble.boundingBox())!.y).toBeGreaterThan((await upper.boundingBox())!.y)
  await page.mouse.move(paper.x + 600, paper.y + 420)
  await expect(bubble).toHaveCount(0)

  // 上の箱が画面の外に出ると、縁の印は 1 つだけ（たたんだ伝言が 2 つとも印を持つ）。押して戻すと、乗せて開く
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height - 80)
  await page.mouse.wheel(0, 60)
  const pointer = page.getByRole("button", { name: "上を見せる" })
  await expect(pointer).toHaveCount(1)
  await expect(page.getByRole("button", { name: "下を見せる" })).toHaveCount(0)
  await pointer.click()
  await expect(pointer).toHaveCount(0)
  await stacks.first().hover()
  await expect(bubble).toBeVisible()
})

test("設定画面のパーツポジションで、コーナーステータスを前へ・後ろへ入れ替えると、角の吹き出しの並びもその順になる（隠すチェックは無い）", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await openSettings(page)
  await settingsDialog(page).getByRole("tab", { name: "パーツポジション" }).click()
  await settingsDialog(page).getByRole("switch", { name: "変更する" }).click()
  const order = settingsDialog(page).getByRole("region", { name: "コーナーステータス" })
  const names = order.getByRole("listitem")
  await expect(names).toHaveCount(2)
  await expect(names.nth(0)).toContainText("たたんだ伝言")
  await expect(names.nth(1)).toContainText("既読の伝言")
  await expect(order.getByRole("checkbox")).toHaveCount(0)
  await expect(order.getByRole("button", { name: "たたんだ伝言を前へ" })).toBeDisabled()
  await order.getByRole("button", { name: "既読の伝言を前へ" }).click()
  await expect(names.nth(0)).toContainText("既読の伝言")
  await settingsDialog(page).getByRole("button", { name: "閉じる", exact: true }).click()
  await backToBook(page)

  // 既読の伝言とたたんだ伝言を付けると、既読の伝言が先に並ぶ
  await openFirstBook(page)
  const {
    entry: { id: book },
    page: shown,
  } = (await aiView(page, ai)) as {
    entry: { id: string }
    page: string
  }
  await addBox(page, 200, 200, "並")
  const box = items(page).filter({ hasText: "並" })
  await writeNote(page, box, "読む", undefined, true)
  const notes = (await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json()).annotations as {
    id: string
  }[]
  for (const n of notes)
    await aiPerform(page, { action: "@matomezu/base:note-read", args: { note: n.id }, on: { page: shown } }, ai)
  await foldNote(page, box, "たたむ")
  const stack = page.getByRole("button", { name: "角の 2 件を見る" })
  await stack.hover()
  const bubble = page.getByRole("group", { name: "角の物" })
  await expect(bubble.getByRole("button").nth(0)).toHaveAttribute("data-read", "true")
  await expect(bubble.getByRole("button").nth(1)).not.toHaveAttribute("data-read")
})

test.describe("2 枚のページのブック", () => {
  test.use({
    books: [
      testBook("note-pages", "伝言の図", [
        drawingPage("np1", { title: "一枚目" }),
        drawingPage("np2", { title: "二枚目" }),
      ]),
    ],
  })

  test("書いている間にほかのページへ移るとスタンドは隠れ、戻ると書きかけのまま出る", async ({ page }) => {
    await page.goto(bookScreenUrl("note-pages", "np1"))
    await addBox(page, 200, 150, "一")
    const box = items(page).filter({ hasText: "一" })
    await openTell(page, box)
    await noteText(tellStand(page)).fill("あとで送る")
    await page.getByRole("tab", { name: "二枚目" }).click()
    await expect(tellStand(page)).toHaveCount(0)
    await page.getByRole("tab", { name: "一枚目" }).click()
    await expect(noteText(tellStand(page))).toHaveValue("あとで送る")
    await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
    await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveText("あとで送る")
  })

  test("送り先が 6 つ以上なら並びの中で送れる。選んだ送り先は、ほかのページへ移って戻っても残り、開くとその行が見える所に送ってある", async ({
    page,
  }) => {
    await page.goto(bookScreenUrl("note-pages", "np1"))
    await joinedAiAuth()
    for (const n of [1, 2, 3, 4, 5, 6]) await joinedAiIn(page, `部屋${n}`)
    await addBox(page, 200, 150, "一")
    const box = items(page).filter({ hasText: "一" })
    await openTell(page, box)
    await directTab(page)
    const recipients = tellStand(page).getByRole("group", { name: "送り先", exact: true })
    await expect(recipients.getByRole("radio")).toHaveCount(7)
    // 並びの中で送れる（並びの見える高さより中身が高い）
    const scroller = recipients.locator("..")
    const { client, scroll } = await scroller.evaluate(el => ({ client: el.clientHeight, scroll: el.scrollHeight }))
    expect(scroll).toBeGreaterThan(client)
    // 最後の行を選び、書きかけのまま、ほかのページへ移って戻ると、選んだ行が見える所に送ってある
    const last = recipients.getByText("部屋6", { exact: true })
    await last.scrollIntoViewIfNeeded()
    await last.click()
    await noteText(tellStand(page)).fill("最後の部屋へ")
    await scroller.evaluate(el => {
      el.scrollTop = 0
    })
    await page.getByRole("tab", { name: "二枚目" }).click()
    await expect(tellStand(page)).toHaveCount(0)
    await page.getByRole("tab", { name: "一枚目" }).click()
    await expect(tellStand(page)).toBeVisible()
    await expect(recipients.getByRole("radio", { name: "部屋6" })).toBeChecked()
    await expect(recipients.getByText("部屋6", { exact: true })).toBeInViewport()
    const r = (await scroller.boundingBox())!
    const row = (await recipients.getByText("部屋6", { exact: true }).boundingBox())!
    expect(row.y).toBeGreaterThanOrEqual(r.y - 1)
    expect(row.y + row.height).toBeLessThanOrEqual(r.y + r.height + 1)
  })
})
