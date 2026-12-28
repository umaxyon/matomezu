// ビジターの窓（LAN のブラウザ = 見るだけ）: ブックスクリーンの下の行の右にビジターの札を出し、書く物（フッタメニューの元に戻す・ツールボックス・郵便箱、右クリックのコピーと AI に伝える）を出さない。
// 伝言の吹き出しを押すと、文だけを見せる（書く所もボタンも無い）。コントロールセンターは利用者の札でなくビジターの札で、郵便箱の画面と歯車が無く、場所が郵便箱を名指してもプロジェクトを出す。
// ワークルームの一覧は、部屋の名前と、管理者なら押せない王冠だけ（鳥も空室・空きも出さない）
import { expect, test } from "./fixtures"
import { aiPerform, userPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { writeNote } from "./helpers/note"
import { addBox, items } from "./helpers/paper"
import { storedRecords } from "./helpers/stored"
import { addProject, showStoryMap } from "./helpers/taskboard"
import { bookScreenUrl, CONTROL_CENTER_URL } from "./helpers/url"

test("ビジターの窓は見るだけ: 札を出し、書く物を出さず、伝言は文だけ見せ、コントロールセンターに郵便箱と歯車が無い", async ({
  page,
  newVisitorPage,
}) => {
  await page.goto(bookScreenUrl("b1", "p1"))
  await addBox(page, 300, 120, "受注")
  await page.keyboard.press("Escape")
  await writeNote(page, items(page).filter({ hasText: "受注" }), "ここを直してほしい")

  const v = await newVisitorPage()
  await v.goto(bookScreenUrl("b1", "p1"))
  // 札は下の行の右端、「□」のすぐ左
  const chip = v.locator("[data-visitor-chip]")
  await expect(chip).toHaveText("ビジター（見るだけ）")
  const chipBox = await chip.boundingBox()
  const widenBox = await v.locator("[data-footer-widen]").boundingBox()
  const gap = widenBox!.x - (chipBox!.x + chipBox!.width)
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap).toBeLessThan(24)
  const box = items(v).filter({ hasText: "受注" })
  await expect(box).toBeVisible()

  // フッタメニュー: 見え方の物は出し、書く物は出さない
  await v.getByRole("button", { name: "まとめ図の構想" }).first().click()
  await expect(v.getByRole("button", { name: "コントロールセンター" }).first()).toBeVisible()
  for (const name of ["元に戻す", "やり直す", "郵便箱を開く", "スクラップトレイを開く"]) {
    await expect(v.getByRole("button", { name })).toHaveCount(0)
  }
  await v.keyboard.press("Escape")

  // 右クリック: コピーも AI に伝えるも無い
  await box.click({ button: "right" })
  const menu = v.getByRole("menu")
  for (const name of ["コピー", "AIに伝える"]) await expect(menu.getByRole("menuitem", { name })).toHaveCount(0)
  await v.keyboard.press("Escape")

  // 伝言は、開いても文だけ
  await v.getByRole("button", { name: "伝言を開く" }).click()
  // 開いたスタンド（吹き出しのスタンドも名前は「伝言」なので、吹き出しのボタンの無い物）
  const stand = v
    .getByRole("group", { name: "伝言", exact: true })
    .filter({ hasNot: v.getByRole("button", { name: "伝言を開く" }) })
  await expect(stand.getByText("ここを直してほしい")).toBeVisible()
  await expect(stand.getByRole("textbox")).toHaveCount(0)
  await expect(stand.getByRole("button")).toHaveCount(0)

  // コントロールセンター: ビジターの札、郵便箱と歯車が無い。利用者の窓の郵便箱の場所を開いてもプロジェクトを出す
  await page.goto(CONTROL_CENTER_URL)
  await page.getByRole("button", { name: "郵便箱" }).first().click()
  await expect(page.getByRole("region", { name: "郵便箱" })).toBeVisible()
  // 部屋 e2e を管理者にする（王冠を見るため）
  const rooms = await storedRecords<{ id: string; name: string }>(page.request, "@matomezu/base:workroom")
  const admin = await userPerform(page, "@matomezu/base:admin-set", {
    workroom: rooms.find(r => r.name === "e2e")?.id ?? "",
  })
  expect(admin, JSON.stringify(admin)).toMatchObject({ ok: true })
  await v.goto(page.url())
  await expect(v.getByText("見るだけ", { exact: true })).toBeVisible()
  await expect(v.getByRole("button", { name: "郵便箱" })).toHaveCount(0)
  await expect(v.getByRole("button", { name: "全体設定" })).toHaveCount(0)
  await expect(v.getByRole("button", { name: "AI を参加させる" })).toHaveCount(0)
  await expect(v.getByRole("region", { name: "郵便箱" })).toHaveCount(0)
  await expect(v.getByRole("button", { name: "プロジェクト", pressed: true })).toBeVisible()
  // ワークルームの一覧: 参加者の様子は届かないので、部屋の名前だけ（空室とも空きとも出さない）
  const room = v.locator("[data-workroom]").filter({ hasText: "e2e" })
  await expect(room).toBeVisible()
  await expect(room.locator("[data-asleep], [data-preparing]")).toHaveCount(0)
  for (const text of ["（空室）", "（空き）"]) await expect(room.getByText(text)).toHaveCount(0)
  // 管理者の部屋は、名前の右に王冠（押せない）。選んだ右の枠も同じ
  await expect(room.getByRole("img", { name: "管理者" })).toBeVisible()
  await room.getByRole("button", { name: "e2e", exact: true }).dispatchEvent("click")
  const panel = v.locator("[data-workroom-panel]")
  await expect(panel.getByRole("img", { name: "管理者" })).toBeVisible()
  await expect(panel.getByRole("button", { name: "管理者" })).toHaveCount(0)
})

test("ビジターの窓のタスクボードは、ストーリーの地図にストーリーを見せ、足すボタンを出さない", async ({
  page,
  newVisitorPage,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const project = (await storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project"))[0]!
  const story = { action: "@matomezu/taskboard:story-add", args: { project: project.id, name: "ログイン" } }
  expect((await aiPerform(page, story)).ok).toBe(true)
  const v = await newVisitorPage()
  await v.goto(CONTROL_CENTER_URL)
  await showStoryMap(v.locator(`[data-board="${project.id}"]`))
  await expect(v.getByText("ログイン")).toBeVisible()
  await expect(v.getByRole("button", { name: "プロジェクトボード" })).toBeVisible()
  await expect(v.getByRole("button", { name: "ストーリー", exact: true })).toHaveCount(0)
  // 右の枠のストーリー名は、直せないので鉛筆を出さない
  await v.locator("[data-story-card]").first().click()
  const side = v.getByRole("complementary", { name: "ストーリー" })
  await expect(side.getByText("ログイン")).toBeVisible()
  await expect(side.getByRole("button", { name: "名前を編集" })).toHaveCount(0)
})

test("利用者がブックを捨てると、開いているビジターの窓から消え、あとで開いたビジターにも渡らない。戻すと、また読める（捨てたときに消えた伝言は出ない）", async ({
  page,
  newVisitorPage,
}) => {
  await page.goto(bookScreenUrl("b1", "p1"))
  await addBox(page, 300, 120, "受注")
  await page.keyboard.press("Escape")
  await writeNote(page, items(page).filter({ hasText: "受注" }), "ここを直してほしい")
  // ブックを開いているビジターと、書庫を見ているビジター
  const reading = await newVisitorPage()
  await reading.goto(bookScreenUrl("b1", "p1"))
  await expect(items(reading).filter({ hasText: "受注" })).toBeVisible()
  await expect(reading.getByRole("button", { name: "伝言を開く" })).toBeVisible()
  const looking = await newVisitorPage()
  await looking.goto(CONTROL_CENTER_URL)
  await looking.evaluate(() => Object.assign(window, { stillOpen: true }))
  await openLibraryScreen(looking)
  const tree = looking.getByRole("navigation", { name: "フォルダ" })
  const row = tree.getByRole("button", { name: "まとめ図の構想", exact: true })
  await expect(row).toBeVisible()
  await expect(tree.getByRole("button", { name: "ゴミ箱", exact: true })).toHaveCount(0)
  const idsGiven = async () => {
    const data = await (await looking.request.get("/api/data")).json()
    return [...data.pages, ...data.folders].map((r: { id: string }) => r.id)
  }
  expect(await idsGiven()).toEqual(expect.arrayContaining(["b1", "p1"]))

  const trash = { action: "@matomezu/base:entry-trash", args: { entry: "b1" } }
  expect(await aiPerform(page, trash)).toMatchObject({ ok: false }) // 窓に出ている間、AI は捨てられない
  expect(await userPerform(page, "@matomezu/base:entry-trash", { entry: "b1" })).toMatchObject({ ok: true })
  await expect(row).toHaveCount(0)
  await expect(tree.getByRole("button", { name: "書庫", exact: true })).toBeVisible() // 画面は書庫のまま
  await expect(items(reading).filter({ hasText: "受注" })).toHaveCount(0)
  const given = await idsGiven()
  for (const id of ["b1", "p1", "library-trash"]) expect(given).not.toContain(id)

  expect(await userPerform(page, "@matomezu/base:entry-restore", { entry: "b1" })).toMatchObject({ ok: true })
  await expect(row).toBeVisible()
  await reading.goto(bookScreenUrl("b1", "p1"))
  await expect(items(reading).filter({ hasText: "受注" })).toBeVisible()
  // 捨てる前から開いている窓で、読み直さずにブックを開く（読み直した窓には、消えた伝言は初めから無い）
  await looking.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "まとめ図の構想" }).dblclick()
  await expect(items(looking).filter({ hasText: "受注" })).toBeVisible()
  expect(await looking.evaluate(() => "stillOpen" in window)).toBe(true)
  await expect(looking.getByRole("button", { name: "伝言を開く" })).toHaveCount(0)
})

test("同じブラウザで開いたビジターの窓が多すぎると訳を出し、ほかの窓を閉じると、その窓に開く", async ({
  newVisitorPage,
}) => {
  const v = await newVisitorPage()
  await v.goto(CONTROL_CENTER_URL)
  await expect(v.getByText("見るだけ", { exact: true })).toBeVisible()
  // ほかの窓の代わりに、同じ画面 cookie で知らせにつなぐ（この窓と合わせて 20 本）
  const cookie = (await v.context().cookies()).map(c => `${c.name}=${c.value}`).join("; ")
  const stops = Array.from({ length: 19 }, () => new AbortController())
  try {
    // 本文を読まずにHTTP レスポンスを手放すと、Node がメモリを回収したときに接続も切れる。
    // 上限で断られても 200 が返るので、最初の知らせが hello なのを確かめ、読み口を持っておく
    const others = await Promise.all(
      stops.map(async stop => {
        const res = await fetch(new URL("/api/events", v.url()), { headers: { Cookie: cookie }, signal: stop.signal })
        expect(res.status).toBe(200)
        const reader = res.body!.getReader()
        const decoder = new TextDecoder()
        let line = ""
        while (!line.includes("\n")) {
          const { done, value } = await reader.read()
          if (done) throw new Error("hello の前に知らせが切れました")
          line += decoder.decode(value, { stream: true })
        }
        expect(line.split("\n")[0]?.trim()).toBe("event: hello")
        return reader
      }),
    )
    const late = await v.context().newPage()
    await late.goto(CONTROL_CENTER_URL)
    await expect(late.getByRole("heading", { name: "開いている窓が多すぎます" })).toBeVisible()
    // 前からの窓はそのまま
    await expect(v.getByText("見るだけ", { exact: true })).toBeVisible()
    await others[0]!.cancel()
    await expect(late.getByText("見るだけ", { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(late.getByRole("heading", { name: "開いている窓が多すぎます" })).toHaveCount(0)
  } finally {
    for (const stop of stops) stop.abort()
  }
})
