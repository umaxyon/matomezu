// 書庫の本に付ける伝言: 鳥ツールで本の行を押すと、その本に付ける伝言のスタンドが出て、付けた伝言は中身の並びの行のそばに出て、ツリーの行には角の印が出る（中身の並びに無ければツリーの行のそばに出る）。
// AI は read_book の bookAnnotations で読み、on.book で既読にすると、行の角のチェックに替わる

import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform, fullIds } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { noteText, removeOnRead, tellStand } from "./helpers/note"
import { picker, pickTool } from "./helpers/tool-picker"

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
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)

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
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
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
  await page.mouse.move(box.x + box.width - 10, box.y + box.height / 2)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)

  await page
    .getByRole("list", { name: "見つかった物" })
    .getByRole("button", { name: /検索で付ける本/ })
    .click()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("索引を足して")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveCount(1)
  const read = (await fullIds(
    page,
    await (await page.request.get(`/api/ai/books/${book}`, { headers: ai })).json(),
  )) as { bookAnnotations?: { props: { text: string } }[] }
  expect(read.bookAnnotations?.map(a => a.props.text)).toEqual(["索引を足して"])
})
