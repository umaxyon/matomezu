// プロジェクト設定: 左のタブで、画面の見出し「全般」（プロジェクト名・チケットプレフィクス・ストーリープレフィクス・チケットサイズ・優先度を出す）・「チケットタグ」・「レーン」を切り替える（切り替えても入れた値は残る）。
// プロジェクト名とチケットプレフィクス・ストーリープレフィクスは必須。チケットプレフィクスは英字 1〜3 字と、最後にハイフン 1 つまでしか打てず、ほかのプロジェクトのチケットプレフィクスかストーリープレフィクスと重なれば知らせる。
// ストーリープレフィクスは英字 1 字しか打てず、どれかのプロジェクト（自分も）のチケットプレフィクスと重なれば知らせる。
// 名前が空か、どれかが重なっている間は保存できない。保存はプロジェクトを直すアクション 1 回で、常駐の答えを待ってから閉じる（断られたらダイアログの中に出す）。
// 全般のタブの末尾には、ほかのプラグインがスロット project-settings-general に置いた行と、その下にプロジェクトのエクスポート（ExportSection。保存・キャンセルには入らない）を出す。
// プロジェクトの名前とプレフィクス、レーンとタグの名前とプロンプトは、保存するまで書きかけ置き場に預ける（ほかの選択と並びは預けない）。
// プロジェクトが無いか、直せなければ（閉じたプロジェクトなど。認可ステップに聞く）、すぐ閉じる
import { useEffect, useId, useState } from "react"
import { NO_RECORD } from "../../../plugin-api"
import {
  type DialogProps,
  Slot,
  useActions,
  useAllowedOn,
  useCoreCatalog,
  useHoldUnfinished,
  useMessages,
  useRecord,
  useRecords,
  useUnfinishedText,
} from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import {
  ActionButton,
  controlClass,
  Dialog,
  Field,
  Form,
  Problem,
  ScreenRegion,
  SideTabs,
  Switch,
  TextField,
} from "../../base/ui"
import { kit } from "../kit"
import { INHERIT_CARD_SIZE, NO_LANE, PROJECT, PROJECT_NAME_MAX } from "../project"
import { PROJECT_UPDATE } from "../project/actions"
import { TICKET } from "../ticket"
import { useSettingsTour } from "../tour/settings-refs"
import { PROJECT_SETTINGS_GENERAL } from "."
import { ProjectCardSizeChoices } from "./CardSizeChoices"
import { ExportSection } from "./ExportSection"
import { LaneSettings } from "./LaneSettings"
import { PrefixFields, prefixState, Required } from "./PrefixFields"
import styles from "./ProjectSettingsDialog.module.css"
import {
  doneLaneBlocked,
  hidesTickets,
  type LaneRow,
  laneRowsOf,
  repeatedKeys,
  type TagRow,
  tagRowsOf,
  updateArgsOf,
} from "./rows"
import { TagSettings } from "./TagSettings"
import { useEditableRows } from "./useEditableRows"

const TABS = ["general", "tags", "lanes"] as const
type Tab = (typeof TABS)[number]
const TAB_TITLES = { general: "General", tags: "Ticket tags", lanes: "Lanes" } as const

export function ProjectSettingsDialog({ args, onClose }: DialogProps<{ project: string }>) {
  const project = useRecord(PROJECT.id, args.project)
  const allowed = useAllowedOn(PROJECT_UPDATE.id, {}, { record: args.project }).ok
  const gone = project === NO_RECORD || !allowed
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  return project === NO_RECORD || !allowed ? null : <Settings project={project} onClose={onClose} />
}

function Settings({
  project,
  onClose,
}: {
  project: Exclude<ReturnType<typeof useRecord<typeof PROJECT.id>>, typeof NO_RECORD>
  onClose: () => void
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const actions = useActions()
  const form = useId()
  const [picked, setTab] = useState<Tab>("general")
  const tour = useSettingsTour(project.id, onClose)
  const tab: Tab = tour.at === undefined ? picked : tour.at === "rows" ? "general" : tour.at
  const on = { record: { kind: PROJECT.id, id: project.id } }
  const [name, setName, settleName] = useUnfinishedText(kit, { on, form: "settings-name" }, project.name)
  const [prefix, setPrefix, settlePrefix] = useUnfinishedText(kit, { on, form: "settings-prefix" }, project.prefix)
  const [storyPrefix, setStoryPrefix, settleStoryPrefix] = useUnfinishedText(
    kit,
    { on, form: "settings-story-prefix" },
    project.storyPrefix,
  )
  const lanes = useEditableRows<LaneRow>(() => laneRowsOf(project), {
    kind: "lane",
    cardSize: INHERIT_CARD_SIZE,
  })
  const tags = useEditableRows<TagRow>(() => tagRowsOf(project), { color: "muted", enabled: true })
  const [cardSize, setCardSize] = useState(project.cardSize)
  const [cardShows, setCardShows] = useState(project.cardShows)
  const [laneShows, setLaneShows] = useState(project.laneShows)
  const [doneKey, setDoneKey] = useState(project.doneLane ?? NO_LANE) // 完了のレーンに選んだ行の鍵（もうあるレーンは id。無ければ none）
  const [workingKey, setWorkingKey] = useState(project.workingLane ?? NO_LANE) // 作業中のレーンに選んだ行の鍵（同じ形）
  const [refused, setRefused] = useState<string | null>(null)
  const settleLanes = useHoldUnfinished(kit, { on, form: "settings-lanes" }, "", lanes.unfinished, lanes.restore)
  const settleTags = useHoldUnfinished(kit, { on, form: "settings-tags" }, "", tags.unfinished, tags.restore)
  const others = useRecords(PROJECT.id, { where: [] }).filter(p => p.id !== project.id)
  const tickets = useRecords(TICKET.id, { where: [] })

  const nameMissing = name.trim() === ""
  const repeatedLanes = repeatedKeys(lanes.rows)
  const doneBlocked = doneLaneBlocked(project, lanes.rows, doneKey, tickets)
  const repeatedTags = repeatedKeys(tags.rows)
  const ready =
    !nameMissing &&
    prefixState(prefix, storyPrefix, others).ready &&
    repeatedLanes.size === 0 &&
    repeatedTags.size === 0 &&
    !doneBlocked

  const save = async () => {
    const done = await actions.performConfirmed(
      PROJECT_UPDATE.id,
      {
        ...updateArgsOf(name, prefix, lanes.rows, tags.rows, doneKey, workingKey, cardSize, cardShows, laneShows),
        storyPrefix: storyPrefix.trim(),
      },
      {
        record: project.id,
      },
    )
    if (done.ok) {
      settleName()
      settlePrefix()
      settleStoryPrefix()
      settleLanes()
      settleTags()
      onClose()
    } else setRefused(t(refusalMessage(catalog, done, kit.message("Changed elsewhere: open the settings again"))))
  }

  return (
    <Dialog
      title={t("Project settings")}
      width={720}
      maxWidth={820}
      height={520}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t("Save")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} onSubmit={() => void save()}>
        <div ref={tour.whole} className={styles.body}>
          <SideTabs
            tabs={TABS.map(id => ({ id, title: t(TAB_TITLES[id]) }))}
            selected={tab}
            onSelect={id => setTab(id as Tab)}
          >
            {/* 選んだタブの中身は、タブごとの画面区画（名前はタブの id から。データに残るので変えない） */}
            <ScreenRegion name={kit.name(`project-settings-tab-${tab}`)}>
              <div className={styles.section} hidden={tab !== "general"}>
                <Field label={t("Project name")} aside={nameMissing && <Required text={t("Required")} />}>
                  {id => (
                    <TextField
                      id={id}
                      className={controlClass}
                      aria-invalid={nameMissing}
                      maxLength={PROJECT_NAME_MAX}
                      value={name}
                      onChange={e => setName(e.target.value)}
                    />
                  )}
                </Field>
                <PrefixFields
                  prefix={prefix}
                  storyPrefix={storyPrefix}
                  others={others}
                  onPrefix={setPrefix}
                  onStoryPrefix={setStoryPrefix}
                />
                <Field label={t("Ticket size")}>
                  {() => <ProjectCardSizeChoices value={cardSize} onChange={setCardSize} />}
                </Field>
                <Field label={t("Show priority")}>
                  {id => (
                    <Switch
                      id={id}
                      label={t("Show priority")}
                      checked={cardShows.priority}
                      onChange={priority => setCardShows({ ...cardShows, priority })}
                    />
                  )}
                </Field>
                <Field label={t("Show volume")}>
                  {id => (
                    <Switch
                      id={id}
                      label={t("Show volume")}
                      checked={cardShows.volume}
                      onChange={volume => setCardShows({ ...cardShows, volume })}
                    />
                  )}
                </Field>
                <div ref={tour.rows} className={styles.addedRows}>
                  <Slot name={PROJECT_SETTINGS_GENERAL} props={{ project: project.id }} />
                </div>
                <ExportSection project={project.id} name={project.name} />
              </div>
              <div className={styles.fill} hidden={tab !== "tags"}>
                <TagSettings
                  preset={tour.at === "tags" ? tags.rows[0]?.key : undefined}
                  tags={tags}
                  repeated={repeatedTags}
                />
              </div>
              <div className={styles.fill} hidden={tab !== "lanes"}>
                <LaneSettings
                  preset={tour.at === "lanes" ? project.workingLane : undefined}
                  lanes={lanes}
                  repeated={repeatedLanes}
                  hides={hidesTickets(project, lanes.rows, tickets)}
                  done={doneKey}
                  onDone={setDoneKey}
                  working={workingKey}
                  onWorking={setWorkingKey}
                  doneBlocked={doneBlocked}
                  count={laneShows.count}
                  onCount={count => setLaneShows({ ...laneShows, count })}
                />
              </div>
            </ScreenRegion>
          </SideTabs>
        </div>
        {refused && <Problem>{refused}</Problem>}
      </Form>
    </Dialog>
  )
}
