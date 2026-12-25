// コントロールセンターの左の列に置くプロジェクトの一覧: 見出しを押して開閉（最初は閉じている）。行ごとに、左のつまみのドラッグで並べ替え・タスクボードを出すチェック・名前。
// 題の行の右に、プロジェクトを作る［＋］とプロジェクトのインポートのアイコン（プロジェクトが無いときは、一覧の所にも作るボタン）。並びと出しているタスクボードは利用者の設定。変えさせない設定のときは、つまみもチェックも押せない
import { useMessages, usePluginState, useRecords, useUpdatePluginState } from "../../../plugin-api/ui"
import { moved } from "../../base"
import { Band, ChevronIcon, EmojiText, Grip, Panel, useGripDrag, useRowSlide } from "../../base/ui"
import { orderedProjects, shownProjects } from "../board/shown"
import { useBoardSettings } from "../board/useBoardSettings"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { ProjectCreateButton } from "../project-create/ui"
import { ImportProjectButton } from "../project-import/ImportProjectButton"
import { useProjectListTourRefs } from "../tour/tour-refs"
import { LIST_OPEN } from "."
import styles from "./ProjectListView.module.css"

export function ProjectListView({ menuHidden }: { menuHidden: boolean }) {
  const t = useMessages(kit)
  const open = usePluginState(kit, LIST_OPEN)
  const updateOpen = useUpdatePluginState(kit, LIST_OPEN)
  const projects = useRecords(PROJECT.id, { where: [] })
  const settings = useBoardSettings()
  const tour = useProjectListTourRefs()
  const ordered = orderedProjects(projects, settings.order)
  const ids = ordered.map(p => p.id)
  const shown = shownProjects(ordered, settings.shown).map(p => p.id)
  const { register, snapshot } = useRowSlide(ids, { from: "snapshot" })
  const { dragRowProps, gripProps, ghost, markClass } = useGripDrag(
    (dragging, over) => {
      if (!settings.canChange) return
      snapshot()
      settings.setOrder(moved(ids, dragging, over), settings.shown === undefined ? shown : undefined)
    },
    ids,
    id => ordered.find(p => p.id === id)?.name,
  )
  const toggle = (id: string) => {
    if (!settings.canChange) return
    settings.setShown(shown.includes(id) ? shown.filter(s => s !== id) : [...shown, id])
  }
  return (
    <Panel inert={menuHidden} ref={tour.whole} className={styles.accordion}>
      <Band folded={!open}>
        <button type="button" className={styles.head} aria-expanded={open} onClick={() => updateOpen(now => !now)}>
          <span className={styles.chevron}>
            <ChevronIcon size={14} />
          </span>
          {t("Projects")}
        </button>
        <ProjectCreateButton look="band" />
        <ImportProjectButton />
      </Band>
      <div className={styles.body} data-open={open}>
        <div className={styles.inner}>
          {ordered.length === 0 ? (
            <div className={styles.empty}>
              <p className={styles.note}>{t("No projects")}</p>
              <ProjectCreateButton look="empty" />
            </div>
          ) : (
            <ul className={styles.list}>
              {ordered.map(project => (
                <li
                  key={project.id}
                  ref={register(project.id)}
                  className={`${styles.row} ${markClass}`}
                  data-project={project.id}
                  {...(settings.canChange ? dragRowProps(project.id) : {})}
                >
                  {settings.canChange ? (
                    <Grip ref={project.id === shown[0] ? tour.grip : undefined} {...gripProps(project.id)} />
                  ) : null}
                  <input
                    ref={project.id === shown[0] ? tour.check : undefined}
                    type="checkbox"
                    aria-label={project.name}
                    checked={shown.includes(project.id)}
                    disabled={!settings.canChange}
                    onChange={() => toggle(project.id)}
                  />
                  <span className={styles.name}>
                    <EmojiText text={project.name} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {ghost}
    </Panel>
  )
}
