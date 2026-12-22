const root = document.documentElement
const board = document.querySelector(".board")
const picture = board.querySelector("img")
const dialog = document.querySelector("dialog")
const closeButton = dialog.querySelector("button")
const preview = dialog.querySelector("img")

const modes = document.querySelectorAll("[data-mode]")
function setTheme(theme) {
  root.dataset.theme = theme
  for (const button of modes) button.setAttribute("aria-pressed", String(button.dataset.mode === theme))
}
setTheme(new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light")
for (const button of modes) {
  button.onclick = () => {
    setTheme(button.dataset.mode)
    if (location.protocol !== "file:") {
      const url = new URL(location.href)
      url.searchParams.set("theme", root.dataset.theme)
      history.replaceState(null, "", url)
    }
  }
}

for (const wire of document.querySelectorAll(".wires path")) {
  const pulse = wire.cloneNode()
  pulse.classList.add("pulse")
  wire.after(pulse)
}

document.querySelector("#language").onclick = () => {
  const english = root.lang === "ja"
  root.lang = english ? "en" : "ja"
  for (const button of modes) {
    const light = button.dataset.mode === "light"
    button.title = english ? (light ? "Light" : "Dark") : (light ? "ライト" : "ダーク")
    button.ariaLabel = button.title
  }
  document.title = "matomezu — " + document.querySelector(`.eyebrow [lang="${root.lang}"]`).textContent
  picture.src = `agents/${root.lang}-board.png`
  picture.alt = english ? "Web app board, other hosts, and the backend workroom’s current task and history" : "Web アプリ開発のボード、ほかのホスト、サーバー担当の現在のタスクと履歴"
  board.ariaLabel = english ? "Enlarge project board" : "プロジェクトボードを拡大"
  closeButton.ariaLabel = english ? "Close" : "閉じる"
}
board.onclick = () => {
  preview.src = picture.src
  preview.alt = picture.alt
  dialog.showModal()
  dialog.scrollTo(0, 0)
}
dialog.onclick = event => {
  if (event.target !== preview) dialog.close()
}
