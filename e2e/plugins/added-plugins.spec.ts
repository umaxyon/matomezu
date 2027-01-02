import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { crc32 } from "node:zlib"
import { DRAWING, testBook, testPage } from "../../test/lineup"
import { aiAuth, expect, joinedAiAuth, type Page, test } from "../fixtures"
import { aiPerform, fullIds, userPerform } from "../helpers/ai"
import { pagesIn } from "../helpers/books"
import { pickFooterMenuTool } from "../helpers/footer-menu"
import { afterFrames } from "../helpers/frames"
import { openLibraryScreen } from "../helpers/library"
import { openNewBookDialog } from "../helpers/new-book"
import { items } from "../helpers/paper"
import { untilReloaded } from "../helpers/reload"
import { enablePlugins, openSettings, settingsDialog } from "../helpers/settings"
import { pickFromMenu } from "../helpers/stage-menu"
import { storedBook, storedBooks, storedPageVersion, storedRecords } from "../helpers/stored"
import { addProject, boardEntered, showStoryMap } from "../helpers/taskboard"
import { bookScreenUrl, CONTROL_CENTER_URL, openFirstBook, urlPlace } from "../helpers/url"

// 追加プラグインの見本 ex2 のフォルダを結んで立てた常駐（playwright.config.ts の plugins）を使う。ex1・ex3 などは、使うテストが自分で足し、テストが終われば外す

// name のファイル 1 つだけを、圧縮せずに入れた zip
function zipOf(name: string, text: string): Buffer {
  const body = Buffer.from(text)
  const sizes = Buffer.alloc(16)
  sizes.writeUInt32LE(crc32(body), 0)
  sizes.writeUInt32LE(body.length, 4)
  sizes.writeUInt32LE(body.length, 8)
  sizes.writeUInt16LE(name.length, 12)
  const u16 = (...values: number[]) => Buffer.from(new Uint16Array(values).buffer)
  const u32 = (...values: number[]) => Buffer.from(new Uint32Array(values).buffer)
  const local = Buffer.concat([u32(0x04034b50), u16(20, 0, 0, 0, 0x21), sizes, Buffer.from(name), body])
  const central = Buffer.concat([
    u32(0x02014b50),
    u16(20, 20, 0, 0, 0, 0x21),
    sizes,
    u16(0, 0, 0),
    u32(0, 0),
    Buffer.from(name),
  ])
  const end = Buffer.concat([u32(0x06054b50), u16(0, 0, 1, 1), u32(central.length, local.length), u16(0)])
  return Buffer.concat([local, central, end])
}

const data = async (page: Page) => (await page.request.get("/api/data")).json()
// 保存したフローのブックの、最初のページのテーマ
const pageTheme = async (page: Page) => {
  const found = await saved(page, flow.id)
  return found
    ? pagesIn<{ settings?: Record<string, unknown> }>(found)[0]?.settings?.["@matomezu/base:page-theme"]
    : undefined
}
const flow = {
  id: "flow-1",
  title: "フロー",
  lineup: [
    {
      kind: "page",
      id: "flow-p1",
      type: "ex2:flow",
      title: "P",
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      items: [{ id: "d1", item: "ex2:diamond", x: 40, y: 40, props: { caption: "判断" } }],
    },
  ],
}

// どのテストも ex2 のフローのブック 1 冊で始める
test.use({ books: [flow] })

// テストが作った一時フォルダ
const temps: string[] = []

// テストが足した追加プラグインは、テストが終われば外す（常駐を空にする用意の口は、追加プラグインを残すため）。一時フォルダも消す
test.afterEach(async ({ context }) => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
  const { plugins } = await (await context.request.get("/api/data")).json()
  for (const { id } of plugins as { id: string }[])
    if (id !== "ex2")
      await context.request.post("/api/plugins/uninstall", {
        headers: aiAuth(),
        data: { id },
      })
})

test("常駐が結んだ追加プラグインを、インストール元と一緒に画面に渡し、画面はその見た目の JS を読む", async ({
  page,
}) => {
  expect((await data(page)).plugins).toEqual([
    {
      id: "ex2",
      version: "1.0.0",
      title: "Example 2",
      ui: expect.stringMatching(/^api\/plugins\/ex2\/ui\.js\?v=\d+$/),
      origin: { kind: "path", path: expect.stringMatching(/test[\\/]added-plugins[\\/]ex2$/) }, // --plugin で写した所
    },
  ])
  await openFirstBook(page)
  await expect(page.locator("[data-ex2-diamond]")).toHaveAccessibleName("判断")
  // ひし形はテーマキー ex2:diamond-fill の色で塗る（見た目では --diamond-fill。変数が無ければ黒になる）
  const paint = await page.locator("[data-ex2-diamond] polygon").evaluate(el => ({
    declared: getComputedStyle(el).getPropertyValue("--diamond-fill").trim(),
    fill: getComputedStyle(el).fill,
  }))
  expect(paint.declared).not.toBe("")
  expect(paint.fill).not.toBe("rgb(0, 0, 0)")
})

test("追加プラグインの形を動かすと、常駐のエンジンも同じアクションを行って残し、読み直しても同じ所にある", async ({
  page,
}) => {
  // 常駐はワーカーのテストをまたいで同じで、前のテストで消した同じ id のページの版の続きから振るので、開いたときの版から数える
  const version = () => storedPageVersion(page.request, "flow-p1")
  const opened = (await version())!
  await openFirstBook(page)
  const diamond = items(page)
  const before = (await diamond.boundingBox())!
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 120, before.y + before.height / 2 + 80, { steps: 8 })
  await page.mouse.up()
  await expect.poll(version).toBe(opened + 1)
  const moved = (await diamond.boundingBox())!
  expect(moved.x).toBeGreaterThan(before.x)
  await page.reload()
  await expect(page.locator("[data-ex2-diamond]")).toBeVisible()
  expect(await items(page).boundingBox()).toEqual(moved)
})

test("追加プラグインの形の道具を使うと、その形の追加のダイアログ（追加プラグインのビュー）が開く", async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "判断")
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 400, paper.y + 300)
  await expect(page.getByRole("dialog", { name: "判断の追加" })).toBeVisible()
})

const loaded = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map(e => new URL(e.name).pathname)
      .filter(p => /^\/api\/plugins\/[^/]+\/ui\./.test(p)),
  )

test("動いている常駐にプラグインをインストールすると、開いている画面が読み直して取り込む。アンインストールすると読み直して消える", async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(page.locator("[data-ex2-diamond]")).toBeVisible()
  await untilReloaded(page, async () => {
    const answer = await page.request.post("/api/plugins/install", {
      headers: aiAuth(),
      data: { source: { kind: "path", path: resolve("test/added-plugins/ex3") } },
    })
    expect(await answer.json()).toEqual({ ok: true, id: "ex3" })
  })
  await expect(page.locator("[data-ex2-diamond]")).toBeVisible()
  expect((await data(page)).plugins.map((p: { id: string }) => p.id)).toEqual(["ex2", "ex3"])
  // 足した ex3 は無効なので、その見た目の JS は配られず、読まない
  await expect.poll(async () => (await loaded(page)).sort()).toEqual(["/api/plugins/ex2/ui.js"])

  await untilReloaded(page, async () => {
    const removed = await page.request.post("/api/plugins/uninstall", { headers: aiAuth(), data: { id: "ex3" } })
    expect(await removed.json()).toEqual({ ok: true })
  })
  await expect(page.locator("[data-ex2-diamond]")).toBeVisible()
  expect((await data(page)).plugins.map((p: { id: string }) => p.id)).toEqual(["ex2"])
})

// 星のビューを結んでいない ex3 の一時のフォルダ（ホストのエンジンでは台帳アセンブルでき、画面の見た目の台帳アセンブルで食い違う）
const ex3WithoutStarView = () => {
  const dir = mkdtempSync(join(tmpdir(), "matomezu-e2e-"))
  temps.push(dir)
  cpSync(resolve("test/added-plugins/ex3"), dir, { recursive: true })
  const ui = join(dir, "ui.ts")
  writeFileSync(ui, readFileSync(ui, "utf8").replace(`items: { [STAR.id]: { view: StarView, icon: STAR_ICON } },`, ""))
  return dir
}
const offStates = async (page: Page) =>
  (await data(page)).plugins.map((p: { id: string; disabled?: boolean }) => [p.id, p.disabled === true])
// 窓 pages のどれかが、組めない追加プラグインをホストで無効に戻し終えるまで待つ（ホストはエンジンを組み直してから答え、窓はそのあと読み直す。重いときは数秒かかる）。
// 戻させる操作の前に呼び、操作のあとで待つ
const turnedOffBy = (...pages: Page[]): Promise<unknown> => {
  const answers = pages.map(p => p.waitForResponse(res => res.url().endsWith("/api/screen-plugins/disable")))
  return Promise.race(answers)
}
// ひし形を出している窓 pages の前で、組めない ex3（dir）を足してから有効にし、無効に戻し終えるまで待つ。
// 足したときの読み直しが済んでから有効にする（続けて行うと、読み直しの途中の窓が、無効に戻す頼みの答えを受けないことがある）
const enableBrokenEx3 = async (dir: string, page: Page, ...others: Page[]) => {
  const pages = [page, ...others]
  await untilReloaded(pages, () => installOnly(page, dir))
  for (const p of pages) await expect(p.locator("[data-ex2-diamond]")).toBeVisible()
  const turnedOff = turnedOffBy(...pages)
  await untilReloaded(pages, () => enableForTest(page, "ex2", "ex3"))
  await turnedOff
}

test("見た目の台帳アセンブルで食い違う追加プラグインがあれば、利用者の窓はホストで無効に戻して開き直し（アンインストールはしない）、設定の「プラグイン」の行にオンにできなかったと出す", async ({
  page,
}) => {
  const dir = ex3WithoutStarView()
  const errors: string[] = []
  page.on("console", m => {
    if (m.type() === "error") errors.push(m.text())
  })
  await openFirstBook(page)
  // 足したときは無効（名乗りと文言だけで組むので、見た目は食い違わない）。有効にすると、見た目の台帳アセンブルで食い違う
  await enableBrokenEx3(dir, page)
  expect(await offStates(page)).toEqual([
    ["ex2", false],
    ["ex3", true],
  ])
  await expect(page.locator("[data-ex2-diamond]")).toBeVisible()
  await expect(page.getByRole("heading", { name: "matomezu を開けません" })).toHaveCount(0)
  expect(errors.some(e => e.includes("plugin ex3 is not added"))).toBe(true)
  await openSettings(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  await expect(dialog.locator("div:has(> button[role=switch])", { hasText: "ex3" })).toContainText(
    "⚠ オンにできませんでした。作り手に伝えてください。理由は AI に聞いてください",
  )
})

test("食い違う追加プラグインで開けない窓が 2 枚あっても、どちらも無効に戻して開く（もう無効のプラグインはホストが飛ばす）", async ({
  page,
  newPage,
}) => {
  const dir = ex3WithoutStarView()
  await openFirstBook(page)
  const other = await newPage()
  await openFirstBook(other)
  await enableBrokenEx3(dir, page, other)
  for (const p of [page, other]) {
    await expect(p.locator("[data-ex2-diamond]")).toBeVisible()
    await expect(p.getByRole("heading", { name: "matomezu を開けません" })).toHaveCount(0)
  }
  expect(await offStates(page)).toEqual([
    ["ex2", false],
    ["ex3", true],
  ])
  // 別のブラウザの窓は、試しが終わっても残り、あとの試しで足した追加プラグインを無効に戻してしまうので閉じる
  await other.context().close()
})

test("ビジターの窓は、食い違う追加プラグインを無効に戻さず、起動エラーの画面で止まって id と理由を出し（AI の view の向け先に数えない）、無効にするボタンの代わりに利用者の画面で開けば直ると出す", async ({
  page,
  newVisitorPage,
}) => {
  const dir = ex3WithoutStarView()
  expect(await installAll(page, dir)).toEqual(["ex3"])
  const v = await newVisitorPage()
  await v.goto("/")
  // 初めて開く窓は、読み込みに時間がかかることがある
  await expect(v.getByRole("heading", { name: "matomezu を開けません" })).toBeVisible({ timeout: 15_000 })
  await expect(v).toHaveTitle("matomezu を開けません")
  await expect(v.getByText("ex3", { exact: true })).toBeVisible()
  await expect(v.getByText("E204 plugin ex3: item ex3:star has no view")).toBeVisible()
  await expect(v.getByRole("button", { name: "無効にして開く" })).toHaveCount(0)
  await expect(v.getByText("利用者の画面で matomezu を開くと、これらのプラグインは無効になります")).toBeVisible()
  // 知らせのつながりを閉じたので、常駐はこの窓を AI の view の向け先に数えない
  const ai = await joinedAiAuth()
  await expect.poll(async () => (await v.request.get("/api/ai/view", { headers: ai })).json()).toBeNull()
  expect(await offStates(page)).toEqual([
    ["ex2", false],
    ["ex3", false],
  ])
})

test("ビジターの窓は、追加プラグインのページを描き、プラグインが変わると読み直す。読めなくなった物の知らせは、利用者の窓にだけ出る", async ({
  page,
  newVisitorPage,
}) => {
  await openFirstBook(page)
  const v = await newVisitorPage()
  await openFirstBook(v)
  await expect(v.locator("[data-ex2-diamond]")).toHaveAccessibleName("判断")
  await untilReloaded([page, v], async () => {
    const answer = await page.request.post("/api/plugins/disable", { headers: aiAuth(), data: { id: "ex2" } })
    expect(await answer.json()).toMatchObject({ ok: true })
  })
  await expect(page.getByRole("alertdialog", { name: "読めない物が 1 件移りました" })).toBeVisible()
  await expect(v.locator("[data-visitor-chip]")).toBeVisible()
  await expect(v.locator("[data-ex2-diamond]")).toHaveCount(0)
  await expect(v.getByRole("alertdialog")).toHaveCount(0)
})

test("無効に戻したプラグインのページを持つブックが在っても、開き直した窓で、関係ないフォルダの名前を変えられる（読めないブックで書庫のアクションが断られない）", async ({
  page,
}) => {
  const dir = ex3WithoutStarView()
  // 窓を開く前に足して有効にする（ホストのエンジンには ex3 が入っているので、AI は ex3 のページを持つブックを作れる）
  expect(await installAll(page, dir)).toEqual(["ex3"])
  const ai = await joinedAiAuth()
  const perform = (action: string, args: object, on?: object) => aiPerform(page, { action, args, on }, ai)
  const book = await perform("@matomezu/base:book-create", { title: "ボードのブック" })
  expect((await perform("@matomezu/base:page-add", { type: "ex3:board" }, { book: book.result.book })).ok).toBe(true)
  expect((await perform("@matomezu/base:folder-create", { title: "関係ない所", into: "library-home" })).ok).toBe(true)
  const turnedOff = turnedOffBy(page)
  await page.goto("/")
  await turnedOff
  expect(await offStates(page)).toEqual([
    ["ex2", false],
    ["ex3", true],
  ])
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  await home.getByRole("button", { name: "関係ない所" }).click({ button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "名前の変更…" }).click()
  await page.getByRole("dialog").getByRole("textbox").fill("画面で変えた名前")
  await page.keyboard.press("Enter")
  await expect(home.getByRole("button", { name: "画面で変えた名前" })).toBeVisible()
  await expect.poll(async () => JSON.stringify((await data(page)).folders)).toContain("画面で変えた名前")
})

test("取り込んだプラグインが置いてほしいと書いたウィジェットは、既定の UI マッピングに足されて出る", async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(page.getByRole("button", { name: "あいさつする" })).toHaveCount(0)
  await untilReloaded(page, async () => {
    const answer = await page.request.post("/api/plugins/install", {
      headers: aiAuth(),
      data: { source: { kind: "path", path: resolve("test/added-plugins/ex1") } },
    })
    expect(await answer.json()).toEqual({ ok: true, id: "ex1" })
  })
  // 足したときは無効なので、読み直した画面が描かれても、有効にするまで置かない
  await expect(page.getByRole("region", { name: "ステージ" })).toBeVisible()
  await afterFrames(page)
  await expect(page.getByRole("button", { name: "あいさつする" })).toHaveCount(0)
  await enablePlugins(page, "ex1")
  await expect(page.getByRole("button", { name: "あいさつする" })).toBeVisible()
  const removed = await page.request.post("/api/plugins/uninstall", { headers: aiAuth(), data: { id: "ex1" } })
  expect(await removed.json()).toEqual({ ok: true })
})

// 作り手の違う見本を一緒に使うテストは、使う見本を自分で足す
// 足した追加プラグインは無効なので、足してから有効にする（テストの用意の口。有効にする操作そのものは、設定の「プラグイン」を使うテストが確かめる）。ex2 は、はじめから有効。
// 返すのは、足したプラグインの id（dirs の順）
const installAll = async (page: Page, ...dirs: string[]): Promise<string[]> => {
  const ids: string[] = []
  for (const dir of dirs) {
    const answer = await page.request.post("/api/plugins/install", {
      headers: aiAuth(),
      data: { source: { kind: "path", path: resolve(dir) } },
    })
    const body = await answer.json()
    expect(body.ok).toBe(true)
    ids.push(body.id)
  }
  await enableForTest(page, "ex2", ...ids)
  return ids
}
// 足した追加プラグインのうち ids の物だけを有効にする（テストの用意の口）
const enableForTest = async (page: Page, ...ids: string[]) =>
  expect((await page.request.post("/api/enable-plugins-for-test", { data: { ids } })).ok()).toBe(true)
// 足すだけ（有効にしない）
const installOnly = async (page: Page, ...dirs: string[]) => {
  for (const dir of dirs) {
    const answer = await page.request.post("/api/plugins/install", {
      headers: aiAuth(),
      data: { source: { kind: "path", path: resolve(dir) } },
    })
    expect((await answer.json()).ok).toBe(true)
  }
}
const saved = (page: Page, id: string) => storedBook(page.request, id)

test("3 つを読ませると、作り手の違うプラグインのボタンが同じ UI マッピングに並び、ex3 のテーマを ex2 のブックに使える", async ({
  page,
}) => {
  await installOnly(page, "test/added-plugins/ex1", "test/added-plugins/ex3")
  expect((await data(page)).plugins.map((p: { id: string }) => p.id)).toEqual(["ex2", "ex1", "ex3"])
  await openFirstBook(page)
  await expect(page.locator("[data-ex2-diamond]")).toBeVisible()
  await untilReloaded(page, () => enableForTest(page, "ex2", "ex1", "ex3"))
  await expect(page.getByRole("button", { name: "あいさつする" })).toBeVisible()
  await page.getByRole("button", { name: "ミントにする" }).click()
  await expect.poll(async () => await pageTheme(page)).toBe("ex3:mint")
  await page.reload()
  await expect(page.getByRole("button", { name: "ミントにする" })).toBeVisible()
  expect(await pageTheme(page)).toBe("ex3:mint")
})

test("AI は actions で追加プラグインのアクションを読み、perform で行える。形は選んだタイプのブックにだけ置ける", async ({
  page,
}) => {
  await installAll(page, "test/added-plugins/ex3")
  await openFirstBook(page)
  // 目次に追加プラグインのアクションとアイテムが出て、ids で全文を引ける
  const { index } = await (await page.request.get("/api/ai/catalog", { headers: aiAuth() })).json()
  expect(Object.keys(index.actions.page)).toContain("ex2:diamond-answer")
  expect(Object.keys(index.items.shape)).toContain("ex3:star")
  const whole = await (
    await page.request.get("/api/ai/catalog?ids=ex2:diamond-answer&ids=ex3:star", { headers: aiAuth() })
  ).json()
  expect(whole.actions[0].description).toContain("Answer a decision")
  expect(whole.items[0].props.properties).toBeDefined()
  const perform = (body: { action: string; args: object; on?: object }) => aiPerform(page, body)
  expect(
    await perform({
      action: "ex2:diamond-answer",
      args: { item: "d1", answer: "yes" },
      on: { page: "flow-p1" },
    }),
  ).toMatchObject({ ok: true })
  await expect(page.locator('[data-ex2-diamond="yes"]')).toBeVisible()
  // ex3 の星は、ex3 を選んでいない ex2 のフローには置けない
  expect(
    await perform({
      action: "@matomezu/paper:item-place",
      args: { item: "ex3:star", at: { x: 300, y: 300 } },
      on: { page: "flow-p1" },
    }),
  ).toMatchObject({ ok: false, reason: "refused" })
})

test("新しいブックのダイアログに追加プラグインのタイプが並び、ex3 のボードは自分の紙で始まって、保存して読み直せる", async ({
  page,
}) => {
  await installAll(page, "test/added-plugins/ex3")
  await openFirstBook(page)
  await pickFromMenu(page, "画面を分割")
  const dialog = await openNewBookDialog(page)
  await page.keyboard.type("星のボード")
  await page.keyboard.press("Enter")
  await expect(dialog).toBeHidden()
  await page.getByRole("button", { name: "ステージを閉じる" }).first().click()
  // ページタブの＋のメニューに、足したプラグインのページのタイプも並ぶ
  await page.getByRole("button", { name: "ページを足す" }).click()
  await expect(page.getByRole("menu").getByRole("menuitem")).toContainText(["フロー", "ボード"])
  await page.getByRole("menuitem", { name: "ボード" }).click()
  await page
    .getByRole("dialog", { name: /^新しい/ })
    .getByRole("button", { name: "作成" })
    .click()
  await expect(page.getByRole("img", { name: "紙" })).toBeVisible()
  const board = async () => (await storedBooks(page.request)).find((b: { title: string }) => b.title === "星のボード")
  await expect
    .poll(async () => {
      const found = await board()
      return found ? pagesIn<{ paper: string }>(found)[0]?.paper : undefined
    })
    .toBe("ex3:square")
  await page.reload()
  expect((await board())?.title).toBe("星のボード")
})

test("ex6 と ex7 を読ませると、ex7 の木箱が ex6 の拡張ポイントのメソッドに答え、ex6 のアクションがその答えを使う（ex7 は ex6 の仕様だけを読む）", async ({
  page,
}) => {
  await installAll(page, "test/added-plugins/ex6", "test/added-plugins/ex7")
  const yard = {
    id: "yard-1",
    title: "置き場",
    lineup: [
      {
        kind: "page",
        id: "yard-p1",
        type: "ex7:yard",
        title: "P",
        paper: "@matomezu/base:a4",
        orientation: "landscape",
        items: [
          { id: "c1", item: "ex7:crate", x: 40, y: 40, props: { load: 3 } },
          { id: "c2", item: "ex7:crate", x: 240, y: 40, props: { load: 4 } },
        ],
      },
    ],
  }
  expect((await page.request.put(`/api/books-for-test/${yard.id}`, { data: { book: yard, base: 0 } })).ok()).toBe(true)
  const perform = (body: { action: string; args: object; on?: object }) => aiPerform(page, body)
  expect(await perform({ action: "ex6:page-weight", args: {}, on: { page: "yard-p1" } })).toMatchObject({
    ok: true,
    result: { weight: 7 },
  })
  // 画面も ex7 の見た目を読み、置き場の木箱を描く
  await page.goto(bookScreenUrl(yard.id, "yard-p1"))
  await expect(page.locator("[data-ex7-crate]")).toHaveCount(2)
})

test("ex11 を読ませると、ex11 の鳥が参加のダイアログの鳥の並びの最後に出て、ex11 の files/ の絵で描き、選ぶと元の配色（ex11 の配色）が選ばれて、その鳥で入る", async ({
  page,
}) => {
  await installAll(page, "test/added-plugins/ex11")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  const face = page.waitForResponse(r => r.url().endsWith("/api/plugins/ex11/files/birds/hina/face.png"))
  const joined = await page.request.post("/api/ai/join", {
    headers: aiAuth(),
    data: { ai: "claude", model: "opus-5", env: "wsl", sessionName: "hina_room", link: "e2e-link-hina", sessionId: "" },
  })
  expect((await joined.json()).ok).toBe(true)
  await page.getByRole("button", { name: "AI エージェントから参加要求が届きました" }).click()
  await page
    .getByRole("dialog", { name: "AI エージェントから参加要求が届きました" })
    .getByRole("button", { name: "受け入れる" })
    .click()
  const dialog = page.getByRole("dialog", { name: "ワークルームに入れます" })
  const birds = dialog.getByRole("group", { name: "鳥" }).getByRole("radio")
  await expect(birds.last()).toHaveAccessibleName("ひな")
  expect((await face).ok()).toBe(true)
  await birds.last().check({ force: true })
  await expect(dialog.getByRole("radio", { name: "チェリーソーダ" })).toBeChecked()
  await dialog.getByRole("button", { name: "受け入れる" }).click()
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(async () =>
      storedRecords<{ name: string; bird: string; palette?: string }>(page.request, "@matomezu/base:workroom"),
    )
    .toEqual([expect.objectContaining({ name: "hina_room", bird: "ex11:bird-kind-hina" })])
  // 元の配色のままなら、ワークルームは配色を持たない（鳥の元の配色で描く）
  expect(
    (await storedRecords<{ palette?: string }>(page.request, "@matomezu/base:workroom"))[0]?.palette,
  ).toBeUndefined()
})

// 止まった鳥の絵 still.json を、鳥の絵の組に足した ex11 の一時のフォルダ
const ex11WithStill = () => {
  const dir = mkdtempSync(join(tmpdir(), "matomezu-e2e-"))
  temps.push(dir)
  cpSync(resolve("test/added-plugins/ex11"), dir, { recursive: true })
  const index = join(dir, "index.ts")
  writeFileSync(
    index,
    readFileSync(index, "utf8").replace('dir: "birds/hina",', 'dir: "birds/hina",\n    still: true,'),
  )
  const body = "M100 200C140 200 180 240 180 300Z"
  const still = { outline: body, faces: [{ part: "feather", shade: 1, d: body }] }
  writeFileSync(join(dir, "files/birds/hina/still.json"), JSON.stringify({ front: still, left: still, right: still }))
  return dir
}

test.describe("鳥を置いた図面", () => {
  test.use({
    books: [
      testBook("b1", "図", [
        testPage(DRAWING, "p1", {
          items: [
            {
              id: "hina",
              item: "@matomezu/bird:shape-bird",
              x: 40,
              y: 40,
              w: 120,
              h: 80,
              props: { bird: "ex11:bird-kind-hina", caption: "" },
            },
          ],
        }),
      ]),
    ],
  })

  test("追加プラグインの鳥は、絵の組に still.json を足すとその線と面で描き、無ければ歩く絵のシートで描く", async ({
    page,
  }) => {
    const bird = items(page).first().locator("svg")
    await installAll(page, "test/added-plugins/ex11")
    await openFirstBook(page)
    await expect(bird.locator("image")).toHaveAttribute("href", /^blob:/)
    await expect(bird.locator("path")).toHaveCount(0)

    // 外すと窓は自分で読み直すので、終わってから足し直す
    await untilReloaded(page, async () => {
      const removed = await page.request.post("/api/plugins/uninstall", { headers: aiAuth(), data: { id: "ex11" } })
      expect(await removed.json()).toEqual({ ok: true })
    })
    await installAll(page, ex11WithStill())
    await expect(bird.locator("g path")).toHaveCount(1)
    await expect(bird.locator("image")).toHaveCount(0)
  })
})

test("ex9 と ex14 を読ませると、ex14 のアクションが、ex9 が許した（writableBy）棚を、自分のスタンプの作成と同じ 1 トランザクションで変えて残し、読み直しても同じ。ex9 が許していない種類には書けない", async ({
  page,
}) => {
  await installAll(page, "test/added-plugins/ex9", "test/added-plugins/ex14")
  const perform = (body: { action: string; args: object; on?: object }) => aiPerform(page, body)
  const shelf = await perform({ action: "ex9:shelf-add", args: { name: "本棚" } })
  expect(shelf.ok).toBe(true)
  const id = shelf.result.shelf as string
  const stored = (await fullIds(page, shelf.result)).shelf as string
  expect(await perform({ action: "ex14:stamp-add", args: { shelf: id, mark: "★" } })).toMatchObject({ ok: true })
  expect(await perform({ action: "ex14:stamp-add", args: { shelf: id, mark: "◎" } })).toMatchObject({ ok: true })
  expect(await perform({ action: "ex14:stamp-add", args: { shelf: "nothing", mark: "★" } })).toMatchObject({
    ok: false,
  })
  const records = (await data(page)).records
  expect(records["ex9:shelf"][stored].stamps).toBe(2)
  expect(
    Object.values(records["ex14:stamp"])
      .map(r => (r as { mark: string }).mark)
      .sort(),
  ).toEqual(["★", "◎"].sort())
  // 読み直しても同じ（常駐が 1 回の書き込みで残している）
  await page.reload()
  expect((await data(page)).records["ex9:shelf"][stored].stamps).toBe(2)
})

test("ex8 を読ませると、自分のプレゼンテーションのビューが開いたページのカードを描き、印刷プレビューは印刷区画 1 つのビュー（printSheet）でページごとに紙を描く", async ({
  page,
}) => {
  await installAll(page, "test/added-plugins/ex8")
  const deck = {
    id: "deck-1",
    title: "単語帳",
    lineup: [
      {
        kind: "page",
        id: "p1",
        type: "ex8:deck",
        title: "1",
        paper: "@matomezu/base:a4",
        orientation: "portrait",
        cards: ["りんご", "みかん"],
      },
      {
        kind: "page",
        id: "p2",
        type: "ex8:deck",
        title: "2",
        paper: "@matomezu/base:a4",
        orientation: "portrait",
        cards: ["ぶどう"],
      },
    ],
  }
  expect((await page.request.put(`/api/books-for-test/${deck.id}`, { data: { book: deck, base: 0 } })).ok()).toBe(true)
  await page.goto(bookScreenUrl(deck.id, "p1"))
  await expect(page.locator("[data-ex8-deck] [data-ex8-card]")).toHaveText(["りんご", "みかん"])
  await pickFromMenu(page, "印刷プレビュー")
  const sheets = page.locator("[data-sheet]")
  await expect(sheets).toHaveCount(2)
  await expect(sheets.nth(0).locator("[data-ex8-card]")).toHaveText(["りんご", "みかん"])
  await expect(sheets.nth(1).locator("[data-ex8-card]")).toHaveText(["ぶどう"])
})

test("ex8 の単語帳が名乗った作例は、書庫のサンプルにタイプの見出しの下で並び、写すと利用者の言語のカードの単語帳として開く", async ({
  page,
}) => {
  await installAll(page, "test/added-plugins/ex8")
  await page.goto("/")
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "サンプル" }).dblclick()
  await expect(page.getByRole("heading", { name: "単語帳" })).toBeVisible()
  await page.locator("[data-example]").filter({ hasText: "果物" }).click()
  const look = page.locator("[data-example-look]")
  await expect(look.locator("[data-ex8-card]")).toHaveText(["りんご", "みかん", "ぶどう"])
  await look.getByRole("button", { name: "書庫に写す" }).click()
  await expect(page.locator("[data-ex8-deck] [data-ex8-card]")).toHaveText(["りんご", "みかん", "ぶどう"])
})

test("ex10 のステージに結ばない宣言（address が push）は、変えると URL の w に入ってブラウザの履歴に積まれ、読み直しても戻り、戻ると前の値に戻る", async ({
  page,
}) => {
  await installOnly(page, "test/added-plugins/ex10")
  await openFirstBook(page)
  await enablePlugins(page, "ex10")
  const tabs = page.locator("[data-ex10-tabs]")
  await expect(tabs).toHaveAttribute("data-tab", "one")
  await tabs.locator("button").nth(1).click()
  await expect(tabs).toHaveAttribute("data-tab", "two")
  await expect.poll(() => urlPlace(page)?.w).toEqual({ "ex10:tab": "two" })
  await page.reload()
  await expect(page.locator("[data-ex10-tabs]")).toHaveAttribute("data-tab", "two")
  await page.goBack()
  await expect(page.locator("[data-ex10-tabs]")).toHaveAttribute("data-tab", "one")
})

test("ex12 のスクリーンアレンジメントに替えると、スクリーンが縦に並び、ブックスクリーンを 2 枚並べてもどちらのステージも大きさを持つ。押したスクリーンがカレントになり、読み直しても並んだまま", async ({
  page,
}) => {
  await installOnly(page, "test/added-plugins/ex12")
  await openFirstBook(page)
  await enablePlugins(page, "ex12")
  await page.locator("[data-ex12-switch] button").nth(0).click()
  const rows = page.locator("[data-ex12-row]")
  await expect(rows).toHaveCount(2)
  // 下の行（巣箱のボタン）は、このスクリーンアレンジメントには無い
  await expect(page.getByRole("button", { name: "コントロールセンター" })).toHaveCount(0)
  await page.locator("[data-ex12-switch] button").nth(3).click()
  await expect(rows).toHaveCount(3)
  const stages = page.getByRole("region", { name: "ステージ" })
  await expect(stages).toHaveCount(2)
  for (const i of [0, 1]) {
    const box = await stages.nth(i).boundingBox()
    expect(box?.height ?? 0).toBeGreaterThan(100)
    expect(box?.width ?? 0).toBeGreaterThan(300)
  }
  // 開いたばかりの 2 枚目がカレント。1 枚目のステージを押すと、そちらがカレントになる
  await expect(rows.nth(2)).toHaveAttribute("data-current", "true")
  await stages.nth(0).click({ position: { x: 20, y: 60 } })
  await expect(rows.nth(1)).toHaveAttribute("data-current", "true")
  await expect.poll(() => urlPlace(page)?.s.length).toBe(3)
  await page.reload()
  await expect(page.locator("[data-ex12-row]")).toHaveCount(3)
  await expect(page.getByRole("region", { name: "ステージ" })).toHaveCount(2)
})

test("版の合わない追加プラグインの zip を選ぶと、版が合わない事と直し方が出る。ほかの理由で読めない物には、理由は AI に聞くよう出る", async ({
  page,
}) => {
  await openFirstBook(page)
  await openSettings(page)
  await settingsDialog(page).getByRole("tab", { name: "プラグイン" }).click()
  await page.getByRole("button", { name: "追加プラグインをインストール…" }).click()
  const dialog = page.getByRole("dialog", { name: "追加プラグインをインストール" })
  const manifest = JSON.parse(readFileSync("test/added-plugins/ex3/matomezu.json", "utf8"))
  const choose = async (over: object) => {
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      dialog.getByRole("button", { name: "zip を選ぶ…" }).click(),
    ])
    const buffer = zipOf("matomezu.json", JSON.stringify({ ...manifest, ...over }))
    await chooser.setFiles({ name: "p.zip", mimeType: "application/zip", buffer })
  }
  const unfit = dialog.getByText("⚠ この matomezu の版に合いません。古い方を更新してください")
  const unread = dialog.getByText("⚠ 読めませんでした。理由は AI に聞いてください")
  await choose({ pluginApi: "99.0.0", later: true })
  await expect(unfit).toBeVisible()
  await expect(unread).toHaveCount(0)
  await choose({ later: true })
  await expect(unread).toBeVisible()
  await expect(unfit).toHaveCount(0)
})

test("Plugins の行: 有効でパーツポジションに出る物を持つ物は［パーツポジションで見る］でその区画だけに絞ったパーツポジションへ移り（× で全部に戻る）、入れた物は［アンインストール］で確かめてから外せる", async ({
  page,
}) => {
  const installed = await page.request.post("/api/plugins/install", {
    headers: aiAuth(),
    data: { source: { kind: "path", path: resolve("test/added-plugins/ex3") } },
  })
  expect(await installed.json()).toEqual({ ok: true, id: "ex3" })
  await openFirstBook(page)
  await enablePlugins(page, "ex3")
  await openSettings(page)
  const dialog = settingsDialog(page)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  const panel = dialog.getByRole("tabpanel", { name: "プラグイン" })
  const box = panel.getByRole("switch", { name: /Example 3/ })
  await expect(box).toBeChecked()
  // ex3 はステージの下にウィジェットを置くので、その区画だけに絞り、ex3 の行に印を付ける。ex2 はパーツポジションに出る物を持たない
  await expect(panel.getByRole("button", { name: "パーツポジションで見る" })).toHaveCount(1)
  await panel.getByRole("button", { name: "パーツポジションで見る" }).click()
  const arrangement = dialog.getByRole("tabpanel", { name: "パーツポジション" })
  await expect(arrangement.getByText("Example 3の物だけ")).toBeVisible()
  const regions = arrangement.getByRole("region")
  await expect(regions).toHaveCount(1)
  await expect(regions.getByRole("listitem").filter({ hasText: "Example 3" })).toHaveCount(1)
  await expect(regions.getByRole("listitem").filter({ hasText: "matomezu" }).first()).toBeVisible() // 区画の中は全部の行を出す
  await arrangement.getByRole("button", { name: "全部の区画を出す" }).click()
  await expect(arrangement.getByText("Example 3の物だけ")).toHaveCount(0)
  await expect.poll(async () => regions.count()).toBeGreaterThan(1)
  await dialog.getByRole("tab", { name: "プラグイン" }).click()
  await expect(box).toBeChecked()
  // --plugin で起動した ex2 も入れた物なので、行の順（ex2・ex3）に 2 つ出る
  await expect(panel.getByRole("button", { name: "アンインストール" })).toHaveCount(2)
  await panel.getByRole("button", { name: "アンインストール" }).last().click()
  const ask = page.getByRole("alertdialog", { name: "Example 3 をアンインストールしますか" })
  await expect(ask).toContainText("ex3 v1.0.0")
  await expect(ask).toContainText("画面を読み直します")
  await ask.getByRole("button", { name: "やめる" }).click()
  await expect(box).toBeChecked()
  await untilReloaded(page, async () => {
    await panel.getByRole("button", { name: "アンインストール" }).last().click()
    await ask.getByRole("button", { name: "アンインストールする" }).click()
  })
  await expect.poll(async () => (await data(page)).plugins.map((p: { id: string }) => p.id)).toEqual(["ex2"])
})

// 同梱した静止画（bird は在り、broken は画像でない）を 1 枚のスライドに並べたマニュアル「Bird guide」を持つ ex1 の一時のフォルダと、bird を置いた手元のスライドのブック
const ex1WithBirdGuide = () => {
  const dir = mkdtempSync(join(tmpdir(), "matomezu-guide-"))
  temps.push(dir)
  cpSync(resolve("test/added-plugins/ex1"), dir, { recursive: true })
  cpSync(resolve("web/src/plugins/base/files/birds/inko/face.png"), join(dir, "files/bird.png"))
  writeFileSync(join(dir, "files/broken.png"), "<svg/>")
  const images = ["bird", "broken"].map(name => ({
    id: `ex1:${name}`,
    enum: "@matomezu/bundled-image:image",
    title: "ex1:sayHello",
    aiDescription: "Example",
    data: { file: `${name}.png` },
  }))
  const slide = images.map((v, i) => ({
    id: `picture-${i}`,
    x: 60 + 300 * i,
    y: 60,
    item: "@matomezu/bundled-image:shape-bundled-image",
    props: { image: v.id, area: { x: 0, y: 0, w: 100, h: 100 }, scale: 2 },
  }))
  const type = "@matomezu/slide-page:slide"
  const leaf = {
    id: "intro",
    title: "Intro",
    type,
    fields: { paper: "@matomezu/base:ratio-16x9", orientation: "landscape", slide },
  }
  const manual = {
    id: "ex1:guide",
    enum: "@matomezu/manual:manual",
    title: "ex1:sayHello",
    aiDescription: "Example",
    data: {
      version: 1,
      editions: {
        en: { title: "Bird guide", pages: [{ id: "slides", title: "Slides", pageType: type, pages: [leaf] }] },
      },
    },
  }
  const engine = join(dir, "index.ts")
  writeFileSync(
    engine,
    readFileSync(engine, "utf8").replace(
      "kit.plugin({",
      `kit.plugin({ enumValues: ${JSON.stringify([...images, manual])},`,
    ),
  )
  const copy = { kind: "page", id: "copy", title: "Copy", type, ...leaf.fields, slide: slide.slice(0, 1) }
  const book = {
    id: "copy-book",
    title: "Copy",
    lineup: [{ kind: "binder", id: "copy-slides", title: "Slides", pageType: type, lineup: [copy] }],
  }
  return { dir, book }
}

test("追加プラグインのマニュアルを開き、同梱した静止画だけを描く", async ({ page }) => {
  const { dir } = ex1WithBirdGuide()
  await installAll(page, dir)
  await page.goto("/")
  await openLibraryScreen(page)
  await page
    .getByRole("list", { name: "書庫 の中身" })
    .getByRole("button", { name: "マニュアル", exact: true })
    .dblclick()
  await page
    .getByRole("list", { name: "マニュアル の中身" })
    .getByRole("button", { name: /Bird guide/ })
    .dblclick()
  const picture = page.locator('img[src^="blob:"]:visible').first()
  await expect(picture).toBeVisible()
  await expect.poll(() => picture.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(page.locator("[data-image-missing]:visible").first()).toHaveText("画像がありません")
})

// ex1 のマニュアル「Bird guide」のバインダをお気に入りに入れてから提供元を無効にし、back なら有効に戻して、書庫で開いたお気に入りの一覧を返す（窓は最後に 1 度だけ開く）
const favoritesAfterDisabling = async (page: Page, back: boolean) => {
  await installAll(page, ex1WithBirdGuide().dir)
  type Entry = { id: string; title: string; systemFolder?: string }
  const lineupOf = async (path: string): Promise<Entry[]> => {
    const answer = await page.request.get(`/api/ai/${path}`, { headers: aiAuth() })
    const read = await fullIds(page, (await answer.json()) as { lineup: Entry[] } | { book: { lineup: Entry[] } })
    return "book" in read ? read.book.lineup : read.lineup
  }
  const manuals = (await lineupOf("folder")).find(e => e.systemFolder === "@matomezu/manual:manuals")
  const guide = (await lineupOf(`folder?folder=${manuals?.id}`)).find(e => e.title === "Bird guide")
  const slides = (await lineupOf(`books/${guide?.id}`)).find(e => e.title === "Slides")
  expect((await userPerform(page, "@matomezu/favorites:favorite-add", { entry: slides?.id })).ok).toBe(true)
  await enableForTest(page, "ex2")
  if (back) await enableForTest(page, "ex2", "ex1")
  await page.goto("/")
  await openLibraryScreen(page)
  await page
    .getByRole("navigation", { name: "フォルダ" })
    .first()
    .getByRole("button", { name: "お気に入り", exact: true })
    .click()
  const favorites = page.getByRole("list", { name: "お気に入り", exact: true })
  await expect(favorites).toBeAttached()
  return favorites.getByRole("listitem")
}

test("お気に入りに入れた追加プラグインのマニュアルのバインダは、提供元が無効の間はお気に入りから隠れる", async ({
  page,
}) => {
  await expect(await favoritesAfterDisabling(page, false)).toHaveCount(0)
})

test("お気に入りに入れた追加プラグインのマニュアルのバインダは、提供元を有効に戻すとまたお気に入りに出る", async ({
  page,
}) => {
  const rows = await favoritesAfterDisabling(page, true)
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText("Slides")
})

test("追加プラグインの静止画を置いた手元のスライドは、提供元が無効でも開け、有効にすると絵が出て、写しと印刷プレビューにも出る", async ({
  page,
}) => {
  const { dir, book } = ex1WithBirdGuide()
  await installOnly(page, dir)
  expect((await page.request.put(`/api/books-for-test/${book.id}`, { data: { book, base: 0 } })).ok()).toBe(true)
  await page.goto(bookScreenUrl(book.id, "copy"))
  await expect(page.locator("[data-image-missing]:visible").first()).toHaveText("画像がありません")

  await page.goto("about:blank")
  await enableForTest(page, "ex2", "ex1")
  await page.goto(bookScreenUrl(book.id, "copy"))
  await expect(page.locator('img[src^="blob:"]:visible').first()).toBeVisible()
  await page.locator('[data-item="picture-0"]').click()
  await page.keyboard.press("ControlOrMeta+c")
  await page.keyboard.press("ControlOrMeta+v")
  await expect(page.locator('[data-item] img[src^="blob:"]')).toHaveCount(2)
  await pickFromMenu(page, "印刷プレビュー")
  await expect(page.locator('[data-sheet] img[src^="blob:"]').first()).toBeVisible()
})

test("ex11 のワークフローは選択して比較するまで適用されず、取り込み後に配布元が残る", async ({ page }) => {
  await installAll(page, "test/added-plugins/ex11")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const board = page.locator("[data-board]")
  await showStoryMap(board)
  await boardEntered(board)
  const button = (name: string) => page.getByRole("button", { name, exact: true })
  await button("ワークフロー").click()
  await button("設定を取り込む").click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("チームのワークフロー")
  await dialog.getByRole("button", { name: "選ぶ", exact: true }).click()
  await expect(dialog).toContainText("Read your workdesk when joining.")
  const stored = async () =>
    (await storedRecords<{ id: string }>(page.request, "@matomezu/workflow:workflow")).filter(r => r.id === "common")
  expect(await stored()).toHaveLength(0)
  await dialog.getByRole("button", { name: "取り込む", exact: true }).click()
  await expect
    .poll(stored)
    .toMatchObject([
      { id: "common", source: "ex11:team", prompts: [{ scene: "join", text: "Read your workdesk when joining." }] },
    ])
  await expect(page.getByText(/最後の取り込み.*ex11:team/)).toBeVisible()
})
