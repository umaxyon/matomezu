const root = document.documentElement
const dialog = document.querySelector("dialog")
const preview = dialog.querySelector("img")
const shots = document.querySelectorAll("[data-shot]")

const choices = document.querySelectorAll("[data-example]")
const firstShot = document.querySelector("article .shot img")
function selectExample(choice) {
  for (const button of choices) button.setAttribute("aria-pressed", String(button === choice))
  firstShot.dataset.shot = "-" + choice.dataset.example
  for (const label of choice.children) firstShot.dataset[label.lang] = label.textContent
  showShot(firstShot)
}

function showShot(img) {
  const lang = root.lang
  img.src = `images/${lang}${img.dataset.shot}.png`
  img.alt = img.dataset[lang]
}

for (const choice of choices) choice.onclick = () => selectExample(choice)
selectExample(choices[0])

document.querySelector("#language").onclick = () => {
  const lang = root.lang === "ja" ? "en" : "ja"
  root.lang = lang
  dialog.querySelector("button").ariaLabel = lang === "ja" ? "閉じる" : "Close"
  document.title = "matomezu — " + document.querySelector(`h1 [lang="${lang}"]`).innerText.replace("\n", " ")
  for (const img of shots) showShot(img)
  update()
}

for (const img of shots) {
  img.parentElement.onclick = () => {
    preview.src = img.src
    preview.alt = img.alt
    dialog.showModal()
    dialog.scrollLeft = (dialog.scrollWidth - dialog.clientWidth) / 2
    dialog.scrollTop = 0
  }
}
dialog.onclick = event => {
  if (event.target !== preview) dialog.close()
}

// 広い画面では、説明に対応する画面例を同じ位置に切り替えて表示する。
const steps = document.querySelector(".steps")
const articles = [...steps.querySelectorAll("article")]
const examples = articles.map(article => article.querySelector(".shot"))
const stage = document.createElement("div")
stage.className = "stage"
const wide = matchMedia("(min-width:901px) and (prefers-reduced-motion:no-preference)")
const motion = matchMedia("(prefers-reduced-motion:no-preference)")
function layout() {
  steps.classList.toggle("moving", wide.matches)
  if (wide.matches) {
    stage.append(...examples)
    steps.prepend(stage)
  } else {
    stage.remove()
    articles.forEach((article, i) => article.append(examples[i]))
  }
  update()
}

const trail = document.querySelector("#trail")
const bird = document.querySelector(".sky img")
const cover = document.querySelector(".cover")
const lengthOfTrail = trail.getTotalLength()
function update() {
  const progress = motion.matches ? Math.min(1, scrollY / innerHeight) : 0
  const point = trail.getPointAtLength((.27 + progress * .62) * lengthOfTrail)
  bird.style.left = point.x / 14.4 + "%"
  bird.style.top = point.y / 1.7 + "%"
  cover.style.transform = `translateY(${progress * -25}px)`
  if (!wide.matches) return
  const index = articles.findLastIndex(article => article.getBoundingClientRect().top <= innerHeight / 2)
  examples.forEach((example, i) => example.classList.toggle("current", i === Math.max(0,index)))
}
layout()
wide.onchange = layout
motion.onchange = update
addEventListener("resize",update)
addEventListener("scroll",update)
