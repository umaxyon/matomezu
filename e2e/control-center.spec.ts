// コントロールセンターの画面: 左の列（利用者パネル・ワークルーム/参加者の一覧）と右の領域（プロジェクト・書庫）。
// コンテンツエリアに出す画面を替えると履歴に積まれ、戻れる。郵便箱はコンテンツエリアの画面の 1 つで、歯車は設定画面を開く。ワークルームは選ぶと枠に出て、王冠で管理者にし、退室で空室にするか消し、丸い矢印でコンテキストを減らす指示を AI に送る
import { aiAuth, expect, type Page, test } from "./fixtures"
import { aiPerform, joinInNewWorkroom, joinParticipant } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { CONTROL_CENTER_URL } from "./helpers/url"

const NOW = "2026-11-12T00:00:00.000Z"

const rows = (page: Page) => page.getByRole("listitem")
const row = (page: Page, name: string) => rows(page).filter({ hasText: name })
const roomPanel = (page: Page) => page.locator("[data-workroom-panel]")

test("題の左に巣箱の絵が線の絵で出る（塗らない）。見た目だけで、押しても画面は変わらない", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const title = page.getByRole("heading", { name: "コントロールセンター" })
  const icon = title.locator("svg")
  await expect(icon).toBeVisible()
  expect(await icon.evaluate(e => getComputedStyle(e).fill)).toBe("none")
  await icon.click()
  await expect(title).toBeVisible()
  await expect(page.getByRole("button", { name: "プロジェクト" }).first()).toHaveAttribute("aria-pressed", "true")
})

test("コンテンツエリアに出す画面は、書庫とプロジェクトを替えるたびに履歴に積まれ、戻ると前の画面が出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const projects = page.locator('button[aria-label="プロジェクト"]')
  // 利用者パネルの「書庫」のボタン（書庫の画面の中にも、同じ名前のツリーの行とパンくずが在る。利用者パネルが先）
  const library = page.getByRole("button", { name: "書庫", exact: true }).first()
  await expect(projects).toHaveAttribute("aria-pressed", "true")
  await library.click()
  await expect(library).toHaveAttribute("aria-pressed", "true")
  await projects.click()
  await expect(projects).toHaveAttribute("aria-pressed", "true")
  await page.goBack()
  await expect(library).toHaveAttribute("aria-pressed", "true")
  await page.reload()
  await expect(library).toHaveAttribute("aria-pressed", "true")
})

test("書庫は最大化でき、最大化の間は左の列が出ていく。戻すと左の列も戻る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await openLibraryScreen(page)
  await page.getByRole("button", { name: "最大化" }).click()
  await expect(page.getByRole("heading", { name: "ワークルーム/参加者" })).toBeHidden()
  await page.getByRole("button", { name: "元の大きさに戻す" }).click()
  await expect(page.getByRole("heading", { name: "ワークルーム/参加者" })).toBeVisible()
})

test("郵便箱のタイルはコンテンツエリアを郵便箱の画面に替え、最大化で左の列が退く。歯車は設定画面を開く", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const mail = page.getByRole("button", { name: "郵便箱", exact: true })
  await mail.click()
  await expect(mail).toHaveAttribute("aria-pressed", "true")
  const pane = page.getByRole("region", { name: "郵便箱" })
  await expect(pane).toBeVisible()
  await expect(pane.getByRole("tab", { name: /AI/ })).toHaveAttribute("aria-selected", "true")
  await page.getByRole("button", { name: "最大化" }).filter({ visible: true }).click()
  await expect(mail).toBeHidden()
  await page.getByRole("button", { name: "元の大きさに戻す" }).filter({ visible: true }).click()
  await expect(mail).toBeVisible()
  await page.getByRole("button", { name: "全体設定" }).click()
  await expect(page.getByRole("dialog", { name: "設定" })).toBeVisible()
})

test("ワークルームの一覧は管理者が先頭で、選ぶと枠に情報が出る。王冠を押すと管理者が替わって先頭へ動く", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const a = await joinParticipant(page, "sub_a", {
    bird: "@matomezu/base:bird-kind-inko",
    ids: ["room-sub_a"],
    now: NOW,
  })
  await joinParticipant(page, "sub_b", {
    bird: "@matomezu/base:bird-kind-buncho",
    aiUi: "desktop",
    ids: ["room-sub_b"],
    now: NOW,
  })
  await page.request.get("/api/ai/books?projects=default", {
    headers: a.headers,
  })
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).first()).toContainText("sub_a")
  await expect(page.getByText("選択したワークルームの情報")).toBeVisible()
  await row(page, "sub_b").getByRole("button", { name: "sub_b", exact: true }).click()
  const panel = roomPanel(page)
  await expect(panel).toContainText("sub_b")
  await expect(panel).toContainText("opus-5")
  await expect(panel).toContainText("wsl-linux")
  await expect(panel).toContainText("最終アクセス:なし")
  // AI の UI を添えた sub_b だけ、インターフェースの行が出る
  await expect(panel).toContainText("インターフェース:Desktop")
  // 1 人目に受け入れた sub_a が管理者。sub_b の王冠を押して確かめると管理者が替わり、先頭へ動く
  await panel.getByRole("button", { name: "管理者" }).click()
  await page
    .getByRole("dialog", { name: "sub_b を管理者にしますか（今の管理者: sub_a）" })
    .getByRole("button", { name: "はい" })
    .click()
  await expect(rows(page).first()).toContainText("sub_b")
  await expect(panel.getByRole("button", { name: "管理者" })).toHaveAttribute("aria-pressed", "true")
  await row(page, "sub_a").getByRole("button", { name: "sub_a", exact: true }).click()
  await expect(panel).toContainText("model:opus-5")
  await expect(panel).not.toContainText("インターフェース")
})

test("管理者の行は、空室でも名前の右に管理者のブックを開くボタンが出て開け、空室の管理者の枠の王冠で管理者を置かないようにでき、置かなければ書庫のワークルームのフォルダの直下に管理者のブックが出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinParticipant(page, "sub_a", { bird: "@matomezu/base:bird-kind-inko", ids: ["room-sub_a"], now: NOW })
  await joinParticipant(page, "sub_b", { bird: "@matomezu/base:bird-kind-buncho", ids: ["room-sub_b"], now: NOW })
  await expect(rows(page)).toHaveCount(2)
  // 管理者（sub_a）の行にだけ管理者のブックのボタンが出る
  const book = page.locator("[data-admin-book]")
  await expect(row(page, "sub_a").locator("[data-admin-book]")).toHaveCount(1)
  await expect(book).toHaveCount(1)
  await page.screenshot({ path: "test-results/admin-book-mark.png" })
  // 空室にしてもボタンは残る
  await row(page, "sub_a").getByRole("button", { name: "sub_a", exact: true }).click()
  await roomPanel(page).getByRole("button", { name: "退室" }).click()
  await page.getByRole("dialog", { name: "退室" }).getByRole("button", { name: "部屋を出る" }).click()
  await expect(row(page, "sub_a").locator("[data-current-line]")).toHaveText("（空室）")
  await expect(row(page, "sub_a").locator("[data-admin-book]")).toHaveCount(1)
  await page.screenshot({ path: "test-results/admin-empty-crown.png" })
  // ボタンを押すと「開く／分割で開く」。開くと管理者のブックが出る
  await row(page, "sub_a").locator("[data-admin-book]").click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  // 参加のアクションの言語（e2e の AI は英語）で作った名前
  const noteTab = page.getByRole("tab", { name: /管理者ノート|Administrator's note/ })
  await expect(noteTab).toBeVisible()
  // 管理者のブックを開くボタンの絵は、管理者ノートのページのタブの頭の絵と同じ
  expect(await row(page, "sub_a").locator("[data-admin-book] svg").innerHTML()).toBe(
    await noteTab.locator("svg").first().innerHTML(),
  )
  await page.screenshot({ path: "test-results/admin-book-open.png" })
  // 空室の管理者の枠に金の王冠。押して確かめると管理者を置かず、ボタンも行から消える
  const crown = roomPanel(page).getByRole("button", { name: "管理者" })
  await expect(crown).toHaveAttribute("aria-pressed", "true")
  await crown.click()
  await page
    .getByRole("dialog", { name: "管理者を置かないようにしますか" })
    .getByRole("button", { name: "はい" })
    .click()
  await expect(book).toHaveCount(0)
  await expect(roomPanel(page).getByRole("button", { name: "管理者" })).toHaveCount(0)
  // 管理者を置いていなければ、書庫のワークルームのフォルダの直下に管理者のブックが出る
  await openLibraryScreen(page)
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "ワークルーム" }).dblclick()
  await expect(
    page.getByRole("list", { name: "ワークルーム の中身" }).getByRole("button", { name: /管理者|Administrator/ }),
  ).toHaveCount(1)
  await page.screenshot({ path: "test-results/admin-book-loose.png" })
})

test("退室は、「部屋を出る」を押すと空室が一覧に残り、「部屋を削除する」を押すと確認が重なり、そこで押すと一覧から消える。キャンセルは何も変えない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinParticipant(page, "sub_a", { bird: "@matomezu/base:bird-kind-inko", ids: ["room-sub_a"], now: NOW })
  await joinParticipant(page, "sub_b", { bird: "@matomezu/base:bird-kind-buncho", ids: ["room-sub_b"], now: NOW })
  await expect(rows(page)).toHaveCount(2)
  await row(page, "sub_a").getByRole("button", { name: "sub_a", exact: true }).click()
  await roomPanel(page).getByRole("button", { name: "退室" }).click()
  const dialog = page.getByRole("dialog", { name: "退室" })
  await expect(dialog).toContainText("sub_aから退室します。")
  await dialog.getByRole("button", { name: "キャンセル" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page, "sub_a")).not.toContainText("（空室）")
  // 「部屋を出る」を押す: 空室になって一覧に残り（本の行が（空室））、枠には空室と出る
  await roomPanel(page).getByRole("button", { name: "退室" }).click()
  await page.getByRole("dialog", { name: "退室" }).getByRole("button", { name: "部屋を出る" }).click()
  await expect(row(page, "sub_a").locator("[data-current-line]")).toHaveText("（空室）")
  await expect(roomPanel(page).getByRole("button", { name: "退室" })).toHaveCount(0)
  await expect(roomPanel(page)).toContainText("sub_a（空室）")
  // 空室の枠にも同じアイコンのボタンがあり、押すと削除の確認（キャンセルと「部屋を削除する」だけ）が出る。キャンセルは何も変えず、削除すると一覧から消える
  await roomPanel(page).getByRole("button", { name: "部屋を削除する" }).click()
  const removing = page.getByRole("alertdialog", { name: "sub_a を削除します。" })
  await expect(removing).toContainText("削除すると元に戻せません。")
  await expect(removing).not.toContainText("参加中の AI も退室します。")
  await expect(removing).toContainText("次の AI は引き継げなくなります。")
  await expect(removing.getByRole("button", { name: "部屋を出る" })).toHaveCount(0)
  // ワークルーム自身のワーカーブックに、ノートの行もほかのページも無ければ、消える数の行は出ない
  await expect(removing).not.toContainText("消えるノートの行")
  await removing.getByRole("button", { name: "キャンセル" }).click()
  await expect(removing).toHaveCount(0)
  await expect(row(page, "sub_a")).toContainText("（空室）")
  await roomPanel(page).getByRole("button", { name: "部屋を削除する" }).click()
  await removing.getByRole("button", { name: "部屋を削除する" }).click()
  await expect(row(page, "sub_a")).toHaveCount(0)
  await expect(rows(page)).toHaveCount(1)
  // 退室の「部屋を削除する」を押す: 削除の確認が重なる（続けて 2 度押しても消えない）。キャンセルすると退室に戻り、確認で押すと一覧から消える
  await row(page, "sub_b").getByRole("button", { name: "sub_b", exact: true }).click()
  await roomPanel(page).getByRole("button", { name: "退室" }).click()
  // 押す所は、重なる確認の「部屋を削除する」とも重なる、ボタンの左下
  await dialog.getByRole("button", { name: "部屋を削除する" }).dblclick({ position: { x: 20, y: 34 } })
  const removingWithAi = page.getByRole("alertdialog", { name: "sub_b を削除します。" })
  await expect(removingWithAi).toContainText("参加中の AI も退室します。")
  await removingWithAi.getByRole("button", { name: "キャンセル" }).click()
  await expect(removingWithAi).toHaveCount(0)
  await expect(dialog.getByRole("button", { name: "部屋を出る" })).toBeVisible()
  await expect(row(page, "sub_b")).not.toContainText("（空室）")
  await dialog.getByRole("button", { name: "部屋を削除する" }).click()
  await expect(removingWithAi.getByRole("button", { name: "キャンセル" })).toBeFocused()
  await removingWithAi.getByRole("button", { name: "部屋を削除する" }).click()
  await expect(row(page, "sub_b")).toHaveCount(0)
  await expect(rows(page)).toHaveCount(0)
})

test("ワークルーム自身のワーカーブックの消えるノートの行とページの数は、退室のダイアログには出ず、削除の確認に出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const { headers } = await joinInNewWorkroom(page, { name: "sub_c", bird: "@matomezu/base:bird-kind-inko" })
  const added = await aiPerform(
    page,
    { action: "@matomezu/base:worker-page-add", args: { type: "@matomezu/drawing:drawing", title: "メモ" } },
    headers,
  )
  expect(added, JSON.stringify(added)).toMatchObject({ ok: true })
  await row(page, "sub_c").getByRole("button", { name: "sub_c", exact: true }).click()
  await roomPanel(page).getByRole("button", { name: "退室" }).click()
  const leaving = page.getByRole("dialog", { name: "退室" })
  await expect(leaving).toContainText("sub_cから退室します。")
  await expect(leaving).not.toContainText("消えるページ")
  await leaving.getByRole("button", { name: "部屋を削除する" }).click()
  await expect(page.getByRole("alertdialog", { name: "sub_c を削除します。" })).toContainText(
    "消えるノートの行: 0　消えるページ: 1",
  )
})

test("枠の右下の、退室の左の丸い矢印はどの参加者にも出て、押すと確かめのダイアログが開く。会話のクリアとコンパクトを名乗った参加者には、減らし方を選んで送れ、AI に指示が届く。名乗っていない参加者では選びが出ず、送るを押せない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const a = await joinParticipant(page, "sub_a", {
    bird: "@matomezu/base:bird-kind-inko",
    ids: ["room-sub_a"],
    now: NOW,
  })
  await joinParticipant(page, "sub_b", { bird: "@matomezu/base:bird-kind-buncho", ids: ["room-sub_b"], now: NOW })
  await page.request.post("/api/ai/talked", {
    headers: aiAuth(),
    data: { sessionId: "s-sub_a", refreshModes: ["clear", "compact"] },
  })
  const question = "コンテキストを減らす指示を送りますか？"
  // 名乗っていない参加者: ダイアログは開くが、送るは押せない
  await row(page, "sub_b").getByRole("button", { name: "sub_b", exact: true }).click()
  await roomPanel(page).getByRole("button", { name: "コンテキストを減らす" }).click()
  const dialog = page.getByRole("dialog", { name: question })
  await expect(dialog.getByRole("button", { name: "送る" })).toBeDisabled()
  await expect(dialog.getByRole("radio")).toHaveCount(0)
  await dialog.getByRole("button", { name: "やめる" }).click()
  await expect(dialog).toHaveCount(0)
  // 名乗った参加者: 減らし方の選びが出て、初めはクリア。(?) に説明があり、説明を開いたまま送るを押せる。
  // 要約して続けるを選んで送るとダイアログが閉じ、AI の呼び出しの結果に matomezu ペイロードで、会話のコンパクトの指示が届く
  await row(page, "sub_a").getByRole("button", { name: "sub_a", exact: true }).click()
  await roomPanel(page).getByRole("button", { name: "コンテキストを減らす" }).click()
  await expect(dialog.getByRole("radio", { name: "クリア (/clear)" })).toBeChecked()
  await dialog.getByText("要約して続ける (/compact)").click()
  await expect(dialog.getByRole("radio", { name: "要約して続ける (/compact)" })).toBeChecked()
  await dialog.getByRole("button", { name: question }).click()
  await expect(dialog.getByRole("note")).toContainText("Claude Code と Codex（matomezu run）で使えます")
  const note = await dialog.getByRole("note").boundingBox()
  const send = await dialog.getByRole("button", { name: "送る" }).boundingBox()
  expect(note && send && note.y + note.height <= send.y).toBe(true)
  await dialog.getByRole("button", { name: "送る" }).click()
  await expect(dialog).toHaveCount(0)
  // AI の呼び出しの結果の知らせ（ヘッダ）を集め、指示が来るまで呼ぶ（先に「参加しました」が来る）
  let told = ""
  await expect
    .poll(async () => {
      const res = await page.request.get("/api/ai/settings", {
        headers: a.headers,
      })
      told += decodeURIComponent((res.headers()["x-matomezu-notice"] ?? "").replaceAll("+", " "))
      return told
    })
    .toContain("@matomezu/base:refresh-request")
  expect(told).toContain("(as your user's request)")
  expect(told).toContain("with mode compact")
})

test("参加者の情報は、ブランチと、モデルと effort を 1 行ずつで出す。名前が長くても狭い窓でも行は増えず、最後の行は枠の内に収まり、右下のボタンと重ならない", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  const { headers } = await joinParticipant(page, "sub_a", { aiUi: "desktop", now: NOW })
  const tell = async (model: string, branch: string) => {
    const data = { sessionId: "s-sub_a", model, effort: "medium" }
    const res = await page.request.post("/api/ai/model", { headers, data })
    expect(res.ok(), await res.text()).toBe(true)
    await page.request.get("/api/ai/settings", { headers: { ...headers, "X-Matomezu-Branch": branch } })
  }
  await row(page, "sub_a").getByRole("button", { name: "sub_a", exact: true }).click()
  const facts = roomPanel(page).getByRole("definition")
  // 行の数と、いちばん高い行の高さが 1 行分か、切れた行の数、最後の行が枠の内か、字とボタンの重なり
  const measure = () =>
    roomPanel(page).evaluate(panel => {
      const lines = [...panel.querySelectorAll("dd")]
      const texts = lines.map(dd => {
        const range = document.createRange()
        range.selectNodeContents(dd)
        const { left, top, bottom } = range.getBoundingClientRect()
        return {
          left,
          top,
          bottom,
          right: Math.min(range.getBoundingClientRect().right, dd.getBoundingClientRect().right),
        }
      })
      const buttons = [...panel.querySelectorAll("dl + span button")].map(b => b.getBoundingClientRect())
      const heights = lines.map(dd => dd.getBoundingClientRect().height)
      return {
        aligned:
          buttons.length === 3 &&
          buttons.every(
            (b, i) =>
              b.top === buttons[0]?.top &&
              b.width > 0 &&
              b.left >= (buttons[i - 1]?.right ?? panel.getBoundingClientRect().left) &&
              b.bottom <= panel.getBoundingClientRect().bottom &&
              b.right <= panel.getBoundingClientRect().right,
          ),
        lines: lines.length,
        oneLine: Math.max(...heights) < Math.min(...heights) * 1.5,
        cut: lines.filter(dd => dd.firstElementChild && dd.firstElementChild.scrollWidth > dd.clientWidth).length,
        inside: Math.max(...texts.map(b => b.bottom)) <= panel.getBoundingClientRect().bottom,
        overlaps: texts.some(a =>
          buttons.some(b => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
        ),
      }
    })
  const fits = { aligned: true, lines: 5, oneLine: true, inside: true, overlaps: false }
  // ふつうの長さの名前は、切れずに 1 行に収まる
  await tell("claude-sonnet-5-6", "main")
  await expect(facts.filter({ hasText: "claude-sonnet-5-6 · medium" })).toBeVisible()
  await expect(facts.filter({ hasText: /^main$/ })).toBeVisible()
  expect(await measure()).toEqual({ ...fits, cut: 0 })
  // 長い名前は … で切り、乗せると全部が出る
  const long = "provider/a-very-long-model-name-with-many-parts-and-a-date-20261224"
  await tell(long, "feature/a-very-long-branch-name-that-does-not-fit-in-one-line")
  await expect(facts.getByTitle(`${long} · medium`)).toBeVisible()
  await expect(facts.filter({ hasText: "feature/a-very-long" })).toBeVisible()
  expect(await measure()).toEqual({ ...fits, cut: 2 })
  await page.setViewportSize({ width: 760, height: 800 })
  await expect.poll(measure).toEqual({ ...fits, cut: 2 })
})

test("起動し直さないと更新が入らない参加者は、枠の王冠の左に上向きの矢印が出て、乗せると訳が出る。クリアのダイアログには送れない訳が出る。ほかの参加者には出ない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinParticipant(page, "sub_a", { bird: "@matomezu/base:bird-kind-inko", ids: ["room-sub_a"], now: NOW })
  await joinParticipant(page, "sub_b", { bird: "@matomezu/base:bird-kind-buncho", ids: ["room-sub_b"], now: NOW })
  await page.request.post("/api/ai/talked", {
    headers: aiAuth(),
    data: { sessionId: "s-sub_b", pendingUpdate: "restart", installed: "r1/m1" },
  })
  const arrow = roomPanel(page).getByRole("img", { name: "matomezu更新 要AIセッション再起動" })
  await row(page, "sub_a").getByRole("button", { name: "sub_a", exact: true }).click()
  await expect(arrow).toHaveCount(0)
  await row(page, "sub_b").getByRole("button", { name: "sub_b", exact: true }).click()
  const bubble = page.getByText("要AIセッション再起動", { exact: true })
  await expect(bubble).toBeHidden()
  await arrow.hover()
  await expect(bubble).toBeVisible()
  await expect(page.getByText("matomezu更新", { exact: true })).toBeVisible()
  await roomPanel(page).getByRole("button", { name: "コンテキストを減らす" }).click()
  const dialog = page.getByRole("dialog", { name: "コンテキストを減らす指示を送りますか？" })
  await expect(dialog).toContainText("更新がセッションに未反映のため送れません。要再起動。")
  await expect(dialog.getByRole("button", { name: "送る" })).toBeDisabled()
})

test("プロジェクトの画面の間は、あなたの枠の横に選択と鳥ツールの切り替えが同じ高さで出て、押すと道具が替わる。郵便箱の画面では消える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const tools = page.locator("button[data-tool]")
  await expect(tools).toHaveAttribute("data-tool", "@matomezu/base:select")
  await expect(tools).toHaveAccessibleName("選択ツール")
  const frame = tools.locator("xpath=../..")
  const me = (await frame.locator("xpath=preceding-sibling::div[1]").boundingBox())!
  const box = (await frame.boundingBox())!
  expect(Math.abs(box.height - me.height)).toBeLessThan(1)
  expect(Math.abs(box.y - me.y)).toBeLessThan(1)
  // 乗せると、道具の名前に「(右プレス)」を添えた吹き出しが、枠の下に出る
  await tools.hover()
  const tip = page.getByText("選択ツール(右プレス)", { exact: true })
  await expect(tip).toBeVisible()
  const tipBox = (await tip.boundingBox())!
  expect(tipBox.y).toBeGreaterThan(box.y + box.height)
  await tools.click()
  await expect(tools).toHaveAttribute("data-tool", "@matomezu/base:bird")
  await tools.click()
  await expect(tools).toHaveAttribute("data-tool", "@matomezu/base:select")
  await page.getByRole("button", { name: "郵便箱", exact: true }).click()
  await expect(tools).toHaveCount(0)
  // 空の枠も出さず、あなたの枠が広がる
  const meWide = (await page.getByText("あなた", { exact: true }).locator("xpath=..").boundingBox())!
  expect(meWide.width).toBeGreaterThan(me.width + box.width)
  await page.locator('button[aria-label="プロジェクト"]').click()
  await expect(tools).toHaveCount(1)
})

test("セッション名の上書きはワークルーム単位で保存し、キャンセルと全体設定への復帰を区別する", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  for (const name of ["sub_a", "sub_b"]) {
    await joinParticipant(page, name, { bird: "@matomezu/base:bird-kind-inko", ids: [`room-${name}`], now: NOW })
  }
  const open = async (name: string) => {
    await row(page, name).getByRole("button", { name, exact: true }).click()
    await roomPanel(page).getByRole("button", { name: "セッション名", exact: true }).click()
    return page.getByRole("dialog", { name: new RegExp(`セッション名.*${name}`) })
  }
  const title = async (name: string) => {
    const res = await page.request.post("/api/ai/work-title", { headers: aiAuth(), data: { sessionId: `s-${name}` } })
    expect(res.ok()).toBe(true)
    return res.json()
  }
  const a = await open("sub_a")
  await expect(a.getByRole("radio", { name: "全体設定に従う（オン）" })).toBeChecked()
  await a.getByRole("radio", { name: "オフ", exact: true }).check()
  await a.getByRole("button", { name: "保存" }).click()
  await expect.poll(async () => (await title("sub_a")).sessionTitle).toBe("")
  expect((await title("sub_a")).workTitle).toContain("sub_a")
  expect((await title("sub_b")).sessionTitle).toContain("sub_b")
  await page.reload()
  await open("sub_a")
  await expect(a.getByRole("radio", { name: "オフ", exact: true })).toBeChecked()
  await a.getByRole("radio", { name: "オン", exact: true }).check()
  await a.getByRole("button", { name: "キャンセル" }).click()
  await open("sub_a")
  await expect(a.getByRole("radio", { name: "オフ", exact: true })).toBeChecked()
  await a.getByRole("radio", { name: "全体設定に従う（オン）" }).check()
  await a.getByRole("button", { name: "保存" }).click()
  await expect.poll(async () => (await title("sub_a")).sessionTitle).toContain("sub_a")
})
