// 書庫の名前の変更と右クリックのメニュー: AI が変えた名前を戻す、行のメニューで変える・作る、ブックの中のページの名前・複製・移動

import type { Locator } from "@playwright/test"
import { expect, test } from "./fixtures"
import { aiPerform, fullIds } from "./helpers/ai"
import { keyLabel } from "./helpers/keys"
import { openLibraryScreen, stopFollowing } from "./helpers/library"
import { storedBook, storedBooks } from "./helpers/stored"
import { BOOK_SCREEN_DEF, urlCurrentScreen } from "./helpers/url"

test("AI が書庫で変えた名前は、その入れ物のフォルダを見せている間に見えたら、書庫の Ctrl+Z で戻せる。見せていないフォルダの中の変更は、開くまで戻らない", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const made = async (action: string, args: object) => {
    const done = await aiPerform(page, { action: action, args: args })
    expect(done).toMatchObject({ ok: true })
    return (await fullIds(page, done.result)) as { folder: string; book: string }
  }
  const shown = (await made("@matomezu/base:folder-create", { title: "見せる所", into: "library-home" })).folder
  const hidden = (await made("@matomezu/base:folder-create", { title: "見せない所", into: "library-home" })).folder
  const seen = (await made("@matomezu/base:book-create", { title: "見える前の名前", into: shown })).book
  const unseen = (await made("@matomezu/base:book-create", { title: "見えない前の名前", into: hidden })).book

  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  await home.getByRole("button", { name: "見せる所" }).dblclick()
  const inside = page.getByRole("list", { name: "見せる所 の中身" })
  await expect(inside.getByRole("button", { name: "見える前の名前" })).toBeVisible()
  // AI が、見せているフォルダの中と、見せていないフォルダの中で、名前を変える
  await made("@matomezu/base:entry-rename", { entry: unseen, title: "AI が見えない所で付けた名前" })
  await made("@matomezu/base:entry-rename", { entry: seen, title: "AI が付けた名前" })
  await expect(inside.getByRole("button", { name: "AI が付けた名前" })).toBeVisible()
  // 書庫の中に焦点を置いて Ctrl+Z: 見えた方が戻る。見せていないフォルダの中の変更は、戻らない
  await inside.getByRole("button", { name: "AI が付けた名前" }).click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(inside.getByRole("button", { name: "見える前の名前" })).toBeVisible()
  await expect.poll(async () => (await storedBook(page.request, seen))?.title).toBe("見える前の名前")
  expect((await storedBook(page.request, unseen))?.title).toBe("AI が見えない所で付けた名前")
  // 見せていなかったフォルダを開くと見えたことになり、Ctrl+Z で戻せる
  await page.getByRole("navigation", { name: "場所" }).getByRole("button", { name: "書庫" }).click()
  await home.getByRole("button", { name: "見せない所" }).dblclick()
  const other = page.getByRole("list", { name: "見せない所 の中身" })
  await other.getByRole("button", { name: "AI が見えない所で付けた名前" }).click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(other.getByRole("button", { name: "見えない前の名前" })).toBeVisible()
  await expect.poll(async () => (await storedBook(page.request, unseen))?.title).toBe("見えない前の名前")
})

test("書庫の行の右クリックのメニューから、名前の変更・ゴミ箱に入れる・開く・中に作る、ができる。ブックの中のページは開く・名前の変更・複製・参照を置く・削除。何も無い所では、作るだけ。Escape で閉じる", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const made = async (action: string, args: object) => {
    const done = await aiPerform(page, { action: action, args: args })
    expect(done).toMatchObject({ ok: true })
    return (await fullIds(page, done.result)) as { folder: string; book: string }
  }
  const folder = (await made("@matomezu/base:folder-create", { title: "メニューの試しの所", into: "library-home" }))
    .folder
  const book = (await made("@matomezu/base:book-create", { title: "メニューの試しのブック", into: folder })).book
  await openLibraryScreen(page)
  // ツリーの開閉の印で中を出すのを見るので、ツリーで追うのを切る
  await stopFollowing(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const menu = page.getByRole("menu")
  // フォルダの行: 開く・中に作る・名前の変更・貼り付け・お気に入り・ゴミ箱
  await home.getByRole("button", { name: "メニューの試しの所" }).click({ button: "right" })
  await expect(menu.getByRole("menuitem")).toHaveText([
    "右プレスメニューSpace",
    "開くEnter",
    "新しいブック…",
    "新しいフォルダ…",
    "新しいページ…",
    "名前の変更…F2",
    `貼り付け${keyLabel("Mod+V")}`,
    "お気に入りに追加",
    "ゴミ箱に入れるDelete",
  ])
  // Escape で閉じる
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
  // 中にフォルダを作る
  await home.getByRole("button", { name: "メニューの試しの所" }).click({ button: "right" })
  await menu.getByRole("menuitem", { name: "新しいフォルダ…" }).click()
  await page.getByRole("dialog").getByRole("textbox").fill("メニューで作った所")
  await page.keyboard.press("Enter")
  await home.getByRole("button", { name: "メニューの試しの所" }).dblclick()
  const inside = page.getByRole("list", { name: "メニューの試しの所 の中身" })
  await expect(inside.getByRole("button", { name: "メニューで作った所" })).toBeVisible()
  // ブックの行: 開く・中にページを作る・名前の変更・コピー・貼り付け・複製・郵便で送る…・お気に入り・ゴミ箱。名前を変える
  await inside.getByRole("button", { name: "メニューの試しのブック" }).click({ button: "right" })
  await expect(menu.getByRole("menuitem")).toHaveText([
    "右プレスメニューSpace",
    "開くEnter",
    "新しいページ…",
    "名前の変更…F2",
    "ロックする",
    `コピー${keyLabel("Mod+C")}`,
    `貼り付け${keyLabel("Mod+V")}`,
    "複製",
    "郵便で送る…",
    "お気に入りに追加",
    "ゴミ箱に入れるDelete",
  ])
  await menu.getByRole("menuitem", { name: "名前の変更…" }).click()
  await page.getByRole("dialog").getByRole("textbox").fill("メニューで変えた名前")
  await page.keyboard.press("Enter")
  await expect(inside.getByRole("button", { name: "メニューで変えた名前" })).toBeVisible()
  // ロックする・ロックを外す（行の今の状態に合う方だけが出る）
  const renamed = inside.getByRole("button", { name: "メニューで変えた名前" })
  await renamed.click({ button: "right" })
  await menu.getByRole("menuitem", { name: "ロックする" }).click()
  await expect.poll(async () => (await storedBook(page.request, book))?.locked).toBe(true)
  await renamed.click({ button: "right" })
  await expect(menu.getByRole("menuitem", { name: "ロックする" })).toHaveCount(0)
  await menu.getByRole("menuitem", { name: "ロックを外す" }).click()
  await expect.poll(async () => (await storedBook(page.request, book))?.locked).toBeUndefined()
  // 何も無い所: 作る・貼り付け
  await inside.click({ button: "right", position: { x: 400, y: 300 } })
  await expect(menu.getByRole("menuitem")).toHaveText([
    "右プレスメニューSpace",
    "新しいブック…",
    "新しいフォルダ…",
    "新しいページ…",
    `貼り付け${keyLabel("Mod+V")}`,
  ])
  await page.keyboard.press("Escape")
  // ツリーの行からも同じメニュー。ゴミ箱に入れる
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  await tree.getByRole("button", { name: "メニューの試しの所 の中を出す" }).click()
  await tree.getByRole("button", { name: "メニューで作った所", exact: true }).click({ button: "right" })
  await menu.getByRole("menuitem", { name: "ゴミ箱に入れる" }).click()
  await expect(tree.getByRole("button", { name: "メニューで作った所", exact: true })).toHaveCount(0)
  // ブックの中のページは、開く・名前の変更・コピー・貼り付け・複製・参照を置く…・郵便で送る…・お気に入り（ページの在るブックで確かめる）
  const books = (await storedBooks(page.request)) as { id: string; title: string }[]
  const first = books[0]!
  await tree.getByRole("button", { name: `${first.title} の中を出す` }).click()
  const pageRow = tree.getByRole("button", { name: "ページ 1", exact: true }).first()
  await pageRow.click({ button: "right" })
  await expect(menu.getByRole("menuitem")).toHaveText([
    "右プレスメニューSpace",
    "開くEnter",
    `分割で開く${keyLabel("Mod+Enter")}`,
    "名前の変更…F2",
    "ロックする",
    `コピー${keyLabel("Mod+C")}`,
    `貼り付け${keyLabel("Mod+V")}`,
    "複製",
    "参照を置く…",
    "郵便で送る…",
    "お気に入りに追加",
    "削除…",
  ])
  await menu.getByRole("menuitem", { name: /^開く/ }).click()
  await expect.poll(() => urlCurrentScreen(page)).toBe(BOOK_SCREEN_DEF)
})

test("書庫のツリーで、ブックの中のページの名前を F2 で変え、右クリックの「複製」で写し、ドラッグでブックの中の行の間・ほかのブックの行の上・ブックの外のフォルダの行の上へ動かせる", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const made = async (action: string, args: object) => {
    const done = await aiPerform(page, { action: action, args: args })
    expect(done).toMatchObject({ ok: true })
    return (await fullIds(page, done.result)) as { folder: string; book: string; page: { page: string } }
  }
  const drawing = { type: "@matomezu/drawing:drawing" }
  const folder = (await made("@matomezu/base:folder-create", { title: "中のページの所", into: "library-home" })).folder
  const a = (
    await made("@matomezu/base:book-create", { title: "中のページ甲", into: folder, page: { ...drawing, title: "甲" } })
  ).book
  await made("@matomezu/base:page-create", { folder: a, ...drawing, title: "乙" })
  const b = (
    await made("@matomezu/base:book-create", { title: "中のページ乙", into: folder, page: { ...drawing, title: "丙" } })
  ).book
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = (name: string) => tree.getByRole("button", { name, exact: true })
  const titlesIn = async (book: string) =>
    ((await storedBook(page.request, book)) as { lineup: { title: string }[] }).lineup.map(e => e.title)
  await tree.getByRole("button", { name: "中のページの所 の中を出す" }).click()
  await tree.getByRole("button", { name: "中のページ甲 の中を出す" }).click()
  await tree.getByRole("button", { name: "中のページ乙 の中を出す" }).click()

  // F2 で名前を変える（クリックで出る「開く／分割で開く」は閉じる）
  await row("甲").click()
  await expect(page.getByRole("menuitem", { name: "分割で開く" })).toBeVisible()
  await page.keyboard.press("Escape")
  await page.keyboard.press("F2")
  await page.getByRole("dialog").getByRole("textbox").fill("甲 改")
  await page.keyboard.press("Enter")
  await expect(row("甲 改")).toBeVisible()

  // 右クリックの「複製」: すぐ後ろに番号付きの名前で写す
  await row("乙").click({ button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "複製" }).click()
  await expect(row("乙 2")).toBeVisible()
  await expect.poll(() => titlesIn(a)).toEqual(["甲 改", "乙", "乙 2"])

  // 行 from を掴んで、行 to の高さの at の所へ落とす。
  // 行 to はツリーの真ん中へ寄せておく（縁の帯で止まると、ツリーが送られ続けて落とす所が変わる）
  const dragTo = async (from: Locator, to: Locator, at: number) => {
    await to.evaluate(e => e.scrollIntoView({ block: "center" }))
    await from.hover()
    const p = (await from.boundingBox())!
    const q = (await to.boundingBox())!
    await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2)
    await page.mouse.down()
    await page.mouse.move(p.x + p.width / 2 + 10, p.y + p.height / 2 + 10, { steps: 2 })
    await page.mouse.move(q.x + q.width / 2, q.y + q.height * at, { steps: 4 })
  }
  // ブックの中の行の間: 乙 2 を 甲 改 の前へ
  await dragTo(row("乙 2"), row("甲 改"), 0.1)
  await expect(row("甲 改")).toHaveAttribute("data-drop", "before")
  await page.mouse.up()
  await expect.poll(() => titlesIn(a)).toEqual(["乙 2", "甲 改", "乙"])
  // ほかのブックの行の上（中へ）: 乙 を 中のページ乙 の末尾へ
  await dragTo(row("乙"), row("中のページ乙"), 0.5)
  await expect(row("中のページ乙")).toHaveAttribute("data-drop", "into")
  await page.mouse.up()
  await expect.poll(() => titlesIn(b)).toEqual(["丙", "乙"])
  await expect.poll(() => titlesIn(a)).toEqual(["乙 2", "甲 改"])
  // ブックの外（フォルダの行の上）へ: 丙 を 中のページの所 へ出すと、ブックの外のページになる
  await dragTo(row("丙"), row("中のページの所"), 0.5)
  await expect(row("中のページの所")).toHaveAttribute("data-drop", "into")
  await page.mouse.up()
  await expect.poll(() => titlesIn(b)).toEqual(["乙"])
  await expect(row("丙")).toBeVisible()
})

test("書庫の Ctrl+C・Ctrl+V はツリーで今いる行のすぐ後ろに写し、右クリックの「コピー」のあとのブックの行の「貼り付け」はその末尾に写す", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const made = async (action: string, args: object) => {
    const done = await aiPerform(page, { action: action, args: args })
    expect(done).toMatchObject({ ok: true })
    return (await fullIds(page, done.result)) as { folder: string; book: string }
  }
  const drawing = { type: "@matomezu/drawing:drawing" }
  const folder = (await made("@matomezu/base:folder-create", { title: "写す所", into: "library-home" })).folder
  const a = (
    await made("@matomezu/base:book-create", { title: "写す元", into: folder, page: { ...drawing, title: "子" } })
  ).book
  const b = (
    await made("@matomezu/base:book-create", { title: "写す先", into: folder, page: { ...drawing, title: "丑" } })
  ).book
  await made("@matomezu/base:page-create", { folder: b, ...drawing, title: "寅" })
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = (name: string) => tree.getByRole("button", { name, exact: true })
  const menu = page.getByRole("menu")
  const titlesIn = async (book: string) =>
    ((await storedBook(page.request, book)) as { lineup: { title: string }[] }).lineup.map(e => e.title)
  await tree.getByRole("button", { name: "写す所 の中を出す" }).click()
  await tree.getByRole("button", { name: "写す元 の中を出す" }).click()
  await tree.getByRole("button", { name: "写す先 の中を出す" }).click()

  // まだ何もコピーしていなければ、貼り付けは押せない
  await row("写す先").click({ button: "right" })
  await expect(menu.getByRole("menuitem", { name: /^貼り付け/ })).toBeDisabled()
  await page.keyboard.press("Escape")
  // Ctrl+C・Ctrl+V: ツリーで今いる行（ページ）のすぐ後ろへ（クリックで出る「開く／分割で開く」は閉じる）
  await row("丑").click()
  await page.keyboard.press("Escape")
  await page.keyboard.press("ControlOrMeta+c")
  await row("子").click()
  await page.keyboard.press("Escape")
  await page.keyboard.press("ControlOrMeta+v")
  await expect.poll(() => titlesIn(a)).toEqual(["子", "丑"])
  // 右クリックのコピーと、ブックの行の貼り付け: その末尾へ
  await row("子").click({ button: "right" })
  await menu.getByRole("menuitem", { name: /^コピー/ }).click()
  await row("写す先").click({ button: "right" })
  await menu.getByRole("menuitem", { name: /^貼り付け/ }).click()
  await expect.poll(() => titlesIn(b)).toEqual(["丑", "寅", "子"])
  expect(await titlesIn(a)).toEqual(["子", "丑"])
})
