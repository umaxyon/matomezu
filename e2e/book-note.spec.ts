// 書庫の本に付ける伝言: 鳥ツールで本の行を押すと、その本に付ける伝言のスタンドが出て、付けた伝言は中身の並びの行のそばに出て、ツリーの行には角の印が出る（中身の並びに無ければツリーの行のそばに出る）。
// AI は read_book の bookAnnotations で読み、on.book で既読にすると、行の角のチェックに替わる

import { expect, joinedAiAuth, type Locator, type Page, test } from "./fixtures"
import { aiPerform, fullIds } from "./helpers/ai"
import { pickBird } from "./helpers/bird-tool"
import { openLibraryScreen } from "./helpers/library"
import { noteText, removeOnRead, tellStand } from "./helpers/note"

test("書庫の画面で鳥ツールにして本の行を押すと、その本に伝言が付き、吹き出しは中身の並びの行のそばに、ツリーの行には角の印が出る。AI が on.book で既読にすると角のチェックに替わる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/")
  await page.bringToFront()
  const ai = await joinedAiAuth()
  const made = await aiPerform(page, {
    action: "@matomezu/base:book-create",
    args: { title: "伝言を付ける本", into: "library-home" },
  })
  expect(made).toMatchObject({ ok: true })
  const book = ((await fullIds(page, made.result)) as { book: string }).book
  expect(
    await aiPerform(page, { action: "@matomezu/base:folder-create", args: { title: "別の所", into: "library-home" } }),
  ).toMatchObject({ ok: true })

  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const row = home.getByRole("button", { name: "伝言を付ける本" })
  await expect(row).toBeVisible()
  // 中身の並びの、物の無い所で右ボタンを長押しし、鳥ツールにする
  const box = (await home.boundingBox())!
  await pickBird(page, { x: box.x + box.width - 20, y: box.y + box.height - 20 })

  await row.click()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("表紙を直して")
  // 読んだら消す伝言は、読まれた時点で期限が来るので、既読のチェックが出るとは限らない
  await removeOnRead(tellStand(page)).uncheck()
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  // 吹き出しは、中身の並びの行の右に 1 つだけ出る（ツリーの同じ本の行は角の印だけ）
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toHaveCount(1)
  await expect(bubble).toContainText("表紙を直して")
  const at = (await row.boundingBox())!
  expect((await bubble.boundingBox())!.x).toBeGreaterThan(at.x + at.width / 2)
  const tree = page.getByRole("navigation", { name: "フォルダ" }).first()
  await expect(tree.getByRole("img", { name: "伝言があります" })).toHaveCount(1)
  // 中身の並びをほかのフォルダに替えると、吹き出しはツリーの本の行のそばに移る
  await home.getByRole("button", { name: "別の所" }).dblclick()
  await expect(page.getByRole("navigation", { name: "場所" }).getByRole("button", { name: "別の所" })).toBeVisible()
  const treeRow = tree.getByRole("button", { name: "伝言を付ける本 伝言があります", exact: true })
  await expect(bubble).toHaveCount(1)
  await expect
    .poll(async () => {
      const t = (await treeRow.boundingBox())!
      const b = (await bubble.boundingBox())!
      return b.x > t.x + t.width / 2 && Math.abs(b.y - t.y) < 80
    })
    .toBe(true)

  // AI は read_book の bookAnnotations で読み、on.book で既読にする
  const read = (await fullIds(
    page,
    await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json(),
  )) as {
    bookAnnotations?: { id: string; props: { text: string } }[]
  }
  expect(read.bookAnnotations?.map(a => a.props.text)).toEqual(["表紙を直して"])
  const note = read.bookAnnotations![0]!.id
  expect(await aiPerform(page, { action: "@matomezu/base:note-read", args: { note }, on: { book } }, ai)).toMatchObject(
    {
      ok: true,
    },
  )
  await expect(page.getByRole("status").filter({ hasText: "AIが伝言を読みました" })).toBeVisible()
  // 読まれた伝言は、吹き出しから行の角の緑のチェックに替わる
  await expect(page.getByTitle("AI既読: 表紙を直して")).toBeVisible()
  await expect(page.getByText("表紙を直して")).toHaveCount(0)
})

test("書庫の本の行に「示す」で付けたマークの鳥は、中身の並びのその本の上の辺に 1 羽だけ出る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/")
  await page.bringToFront()
  await joinedAiAuth()
  const made = await aiPerform(page, {
    action: "@matomezu/base:book-create",
    args: { title: "マークを付ける本", into: "library-home" },
  })
  expect(made).toMatchObject({ ok: true })
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const row = home.getByRole("button", { name: "マークを付ける本" })
  await expect(row).toBeVisible()
  const box = (await home.boundingBox())!
  await pickBird(page, { x: box.x + box.width - 20, y: box.y + box.height - 20 })
  await row.click()
  await tellStand(page).getByRole("button", { name: "示す", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bird = page.getByRole("button", { name: "e2eへのマーク", exact: true })
  await expect(bird).toHaveCount(1)
  const at = (await row.boundingBox())!
  const stood = (await bird.boundingBox())!
  expect(Math.abs(stood.y + stood.height - at.y)).toBeLessThan(12)
  expect(stood.x).toBeGreaterThan(at.x - stood.width)
  expect(stood.x).toBeLessThan(at.x + at.width)
})

test("書庫の検索の結果の本の行も、鳥ツールで押すとその本に伝言が付く", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/")
  await page.bringToFront()
  const ai = await joinedAiAuth()
  const made = await aiPerform(page, {
    action: "@matomezu/base:book-create",
    args: { title: "検索で付ける本", into: "library-home" },
  })
  expect(made).toMatchObject({ ok: true })
  const book = ((await fullIds(page, made.result)) as { book: string }).book

  await openLibraryScreen(page)
  await page.getByRole("textbox", { name: "名前で検索" }).fill("検索で付ける")
  await page.keyboard.press("Enter")
  const head = page.getByRole("status").filter({ hasText: "を含む名前" })
  await expect(head).toHaveText("「検索で付ける」を含む名前: 1 件")
  // 結果の見出しの上で右ボタンを長押しし、鳥ツールにする
  const box = (await head.boundingBox())!
  await pickBird(page, { x: box.x + box.width - 10, y: box.y + box.height / 2 })

  await page
    .getByRole("list", { name: "見つかった物" })
    .getByRole("button", { name: /検索で付ける本/ })
    .click()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("索引を足して")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  // 吹き出しは、ツリーの同じ本の行でなく、押した結果の行のそばに出る
  await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveCount(1)
  await expectBeside(
    page.getByRole("button", { name: "伝言を開く" }),
    page.getByRole("list", { name: "見つかった物" }).getByRole("button", { name: /検索で付ける本/ }),
  )
  const read = (await fullIds(
    page,
    await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json(),
  )) as { bookAnnotations?: { props: { text: string } }[] }
  expect(read.bookAnnotations?.map(a => a.props.text)).toEqual(["索引を足して"])
})

// 物 thing が、行 row の高さにあり、行の左の端より右に始まる（同じ本を描いたもう片方の行のそばではない）
async function expectBeside(thing: Locator, row: Locator) {
  await expect
    .poll(async () => {
      const [t, r] = [await thing.boundingBox(), await row.boundingBox()]
      return t !== null && r !== null && t.x >= r.x - 4 && t.y < r.y + r.height + 4 && t.y + t.height > r.y - 4
    })
    .toBe(true)
}

const treeOf = (page: Page) => page.getByRole("navigation", { name: "フォルダ" }).first()
const treeRowOf = (page: Page, name: string) => treeOf(page).locator("[data-library-row]", { hasText: name }).last()
const bubble = (page: Page) => page.getByRole("button", { name: "伝言を開く" })
const frame = (page: Page) => page.locator("[data-anchor-frame]")

async function openWithBooks(page: Page, titles: readonly string[]) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/")
  await page.bringToFront()
  await joinedAiAuth()
  for (const title of titles)
    expect(
      await aiPerform(page, { action: "@matomezu/base:book-create", args: { title, into: "library-home" } }),
    ).toMatchObject({ ok: true })
  await openLibraryScreen(page)
}

async function writeNote(page: Page, text: string) {
  await noteText(tellStand(page)).fill(text)
  await removeOnRead(tellStand(page)).uncheck()
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
}

test("ふつうのフォルダでツリーの本の行に付けると、枠も吹き出しもその行のそばに出て、右の同じ本の行に角の印が出る。書かずに閉じれば元の行に残り、開き直すと右の行のそばに出る", async ({
  page,
}) => {
  const name = "ツリーで付ける本"
  await openWithBooks(page, [name])
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const row = home.getByRole("button", { name })
  const treeRow = treeRowOf(page, name)
  const box = (await home.boundingBox())!
  await pickBird(page, { x: box.x + box.width - 20, y: box.y + box.height - 20 })

  // 乗せている間の枠は、乗せた行に出る
  await row.hover()
  await expectBeside(frame(page), row)
  await treeRow.hover()
  await expect.poll(async () => (await frame(page).boundingBox())!.x < (await row.boundingBox())!.x).toBe(true)

  await treeRow.click()
  await expect(tellStand(page)).toBeVisible()
  await writeNote(page, "ツリーから")
  await expect(bubble(page)).toHaveCount(1)
  await expectBeside(bubble(page), treeRow)
  await expect(home.getByRole("img", { name: "伝言があります" })).toHaveCount(1)

  // 右の行を押して、書かずに閉じる: 前の伝言は、付けたツリーの行のそばに戻る
  await row.click()
  await expect(tellStand(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(tellStand(page)).toHaveCount(0)
  await expectBeside(bubble(page), treeRow)

  // 右の行を押して書きかけたまま、付いている伝言を開いても同じ
  await row.click()
  await noteText(tellStand(page)).fill("書きかけ")
  await bubble(page).click()
  await expect(tellStand(page)).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expectBeside(bubble(page), treeRow)

  // 開き直すと、右の行のそばに出て、角の印は消える
  await page.reload()
  await openLibraryScreen(page)
  await expect(bubble(page)).toHaveCount(1)
  await expectBeside(bubble(page), row)
  await expect(home.getByRole("img", { name: "伝言があります" })).toHaveCount(0)
})

test("お気に入りの行に付けた伝言は、ツリーの同じ本の行でなく、その行のそばに出る", async ({ page }) => {
  const name = "お気に入りで付ける本"
  await openWithBooks(page, [name])
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name }).click({ button: "right" })
  await page.getByRole("menuitem", { name: "お気に入りに追加" }).click()
  await treeOf(page).getByRole("button", { name: "お気に入り", exact: true }).click()
  const row = page
    .getByRole("list", { name: "お気に入り", exact: true })
    .getByRole("button", { name: new RegExp(name) })
    .first()
  const contents = (await page.locator("[data-library-contents]").boundingBox())!
  await pickBird(page, { x: contents.x + contents.width - 10, y: contents.y + contents.height - 10 })
  await row.hover()
  await expectBeside(frame(page), row)
  await row.click()
  await expect(tellStand(page)).toBeVisible()
  await writeNote(page, "お気に入りから")
  await expect(bubble(page)).toHaveCount(1)
  await expectBeside(bubble(page), row)
})

test("ツリーだけを出す幅の狭い画面でも、ツリーの本の行を押すと枠とスタンドが出て、伝言が付く", async ({ page }) => {
  const name = "狭い画面で付ける本"
  await openWithBooks(page, [name])
  await page.setViewportSize({ width: 600, height: 700 })
  await expect(page.locator("[data-library-contents]")).toBeHidden()
  const tree = (await treeOf(page).boundingBox())!
  await pickBird(page, { x: tree.x + tree.width - 10, y: tree.y + tree.height - 10 })
  const treeRow = treeRowOf(page, name)
  await treeRow.hover()
  await expectBeside(frame(page), treeRow)
  await treeRow.click()
  await expect(tellStand(page)).toBeVisible()
  await writeNote(page, "狭い画面から")
  await expect(bubble(page)).toHaveCount(1)
})
