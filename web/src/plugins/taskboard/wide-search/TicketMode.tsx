// 横断検索のチケットモード: 入力の言葉（題名・番号・チケット履歴・本文）に当たったチケットと、プロジェクト・タグ・ストーリー・優先度の選びで、タスクボードのチケットを絞る。
// 絞りは窓の状態に持ち、パネルを閉じても残る（パネルの印の × で外す）。絞りの状態が無い間は、ボードに出しているプロジェクトが選ばれた状態で始める。言葉は打つのを待ってから、チケットとチケット履歴の両方をホストで探す。
// 言葉も選びも空なら絞らない

import { useEffect, useRef, useState } from "react"
import { NO_STATE } from "../../../plugin-api"
import { useMessages, useRecords, useResetPluginState, useUpdatePluginState } from "../../../plugin-api/ui"
import {
  ChoiceText,
  EmojiText,
  MultiChoices,
  useWideSearch,
  WIDE_SEARCH_LIMIT_MAX,
  type WideSearchModeProps,
} from "../../base/ui"
import { SHOWN_BOARD } from "../board"
import {
  orderedProjects,
  PRIORITIES,
  shownProjects,
  ticketsOfProjects,
  VOLUMES,
  withoutClosedChoices,
} from "../board/shown"
import { useBoardSettings } from "../board/useBoardSettings"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { STORY } from "../story"
import { PROJECT_BOARD_SHOWN, storiesOf, storyChoiceLabel, withTicketsShown } from "../story/shown"
import { TICKET } from "../ticket"
import { HISTORY } from "../ticket-history"
import { useShowProjectsArea } from "../useShowProjectsArea"
import { TICKET_FILTER } from "."
import { FilterBanner } from "./FilterBanner"
import { FilterChip } from "./FilterChip"
import {
  filterTickets,
  isFiltering,
  isInitialChoice,
  NO_FILTER,
  NO_STORY_FILTER,
  NO_TAGS,
  searchTerms,
  type TicketFilter,
  ticketHits,
  ticketIdsOf,
  toggled,
} from "./filter"
import styles from "./TicketMode.module.css"
import { useTicketFilter } from "./useTicketFilter"

const WAIT_MS = 250

export function TicketMode({ term, setTerm }: WideSearchModeProps) {
  const t = useMessages(kit)
  const search = useWideSearch()
  const filter = useTicketFilter()
  const update = useUpdatePluginState(kit, TICKET_FILTER)
  const updateShownBoards = useUpdatePluginState(kit, SHOWN_BOARD)
  const reset = useResetPluginState(kit, TICKET_FILTER)
  const allProjects = useRecords(PROJECT.id, { where: [] })
  const projects = orderedProjects(allProjects, [])
  const settings = useBoardSettings()
  const showProjectsArea = useShowProjectsArea()
  const tickets = useRecords(TICKET.id, { where: [] })
  const stories = useRecords(STORY.id, { where: [] })
  const [failed, setFailed] = useState(false)
  // 出しているタスクボードのプロジェクト（絞りの状態が無い間、選びの初めの状態になる）
  const shown = shownProjects(orderedProjects(allProjects, settings.order), settings.shown)
  const shownIds = shown.map(p => p.id)
  // 絞りを変える（選んだあとで閉じられたプロジェクトの選びは、外してから変える）
  const change = (f: (now: TicketFilter) => TicketFilter) =>
    update(now => f(now === NO_STATE ? { ...NO_FILTER, projects: shownIds } : withoutClosedChoices(now, allProjects)))
  const latest = useRef(0) // 最後に頼んだ問い合わせの番号（それ以外の返りは捨てる）
  const first = useRef(true)
  const restored = useRef<string | null>(null) // 開き直したときに、絞りから入力に戻した言葉（それで問い合わせ直すまで）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 言葉が変わったときだけ探す
  useEffect(() => {
    // 開き直したとき、絞りに言葉が残っていれば入力に戻す（言葉が空のまま、残っている絞りを消さない）
    const kept = filter === NO_STATE ? "" : filter.term
    if (first.current) {
      first.current = false
      if (term === "" && kept !== "") {
        restored.current = kept
        setTerm(kept)
        return
      }
    }
    const words = term.trim()
    const n = ++latest.current
    const again = words === restored.current
    restored.current = null
    if (words === "") {
      setFailed(false)
      // 言葉を消して、選びが初めの状態（出しているプロジェクトだけ）のままなら、絞りごと解く
      update(now => {
        if (now === NO_STATE || (now.term === "" && now.hits === null)) return now
        const rest = { ...withoutClosedChoices(now, allProjects), term: "", hits: null }
        return isInitialChoice(rest, shownIds) ? NO_STATE : rest
      })
      return
    }
    const timer = setTimeout(() => {
      const terms = searchTerms(words)
      void searchAll(search, terms).then(
        found => {
          if (n !== latest.current) return
          setFailed(false)
          const ids = ticketHits(found, terms, tickets, allProjects)
          // 戻した言葉で問い合わせ直した答えは、絞りがその言葉のまま残っているときだけ入れる（その間に解かれた絞りを戻さない）
          if (again) update(now => (now !== NO_STATE && now.term === words ? { ...now, hits: ids } : now))
          else change(now => ({ ...now, term: words, hits: ids }))
        },
        () => {
          if (n === latest.current) setFailed(true)
        },
      )
    }, WAIT_MS)
    return () => clearTimeout(timer)
  }, [term])
  // 絞りの言葉がよそで消されたら（ろうとのボタン・「検索中」の ×）、入力の言葉も消す
  const keptTerm = filter === NO_STATE ? "" : filter.term
  const prevKept = useRef(keptTerm)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 絞りの言葉が変わったときだけ見る
  useEffect(() => {
    if (prevKept.current !== "" && keptTerm === "" && term.trim() !== "") setTerm("")
    prevKept.current = keptTerm
  }, [keptTerm])
  const f = filter === NO_STATE ? { ...NO_FILTER, projects: shownIds } : filter
  const active = isFiltering(filter)
  // 件数はボードに出るカードの数: 絞りが効いていれば開いているプロジェクト全部（合うチケットのボードは下で足す）、効いていなければ出しているボードのチケット
  const countable = ticketsOfProjects(tickets, isFiltering(f) ? projects : shown)
  const matched = active ? filterTickets(countable, f, stories, allProjects) : []
  const count = filterTickets(countable, f, stories, allProjects).length
  // 絞りが有効になったら、コントロールセンターのコンテンツエリアをプロジェクトの表示（タスクボード）にする（書庫の表示なら引っ込む）。
  // コントロールセンターのコードは読まず、画面の場所に入れる宣言 content-area の id と値で土台に頼む。同じ値なら何も起きない。開き直しただけでは頼まない。
  // ストーリーの地図を見せているタスクボードは、絞ったチケットが見えるよう、プロジェクトボードにする（ストーリーのボードは、下の絞りの条件が変わったときに見る）
  const wasActive = useRef(active)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 絞りが有効になったときだけ見る
  useEffect(() => {
    if (active && !wasActive.current) {
      showProjectsArea()
      updateShownBoards(now => {
        const next = { ...now }
        for (const id of allProjects.map(p => p.id)) if (next[id]?.kind !== "story") next[id] = PROJECT_BOARD_SHOWN
        return next
      })
    }
    wasActive.current = active
  }, [active, showProjectsArea])
  // 利用者が絞りの条件を変えるたびに、絞りに合うチケットのどれかが並ばないボード（ストーリーのボード・ストーリーの地図）を、プロジェクトボードにする（絞りを外しても戻さない）。
  // チケットが変わっただけ（AI の書き込みなど）では替えない。開き直しただけでも替えない
  const condition = active ? JSON.stringify(filter) : ""
  const prevCondition = useRef(condition)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 絞りの条件が変わったときだけ見る
  useEffect(() => {
    if (condition !== "" && condition !== prevCondition.current)
      updateShownBoards(now => withTicketsShown(now, matched))
    prevCondition.current = condition
  }, [condition])
  // 絞りに合うチケットのプロジェクトと、選びで指したプロジェクトは、出すタスクボードに足す（利用者の設定。絞りを外しても戻さない）
  const missing = [...new Set([...f.projects, ...matched.map(tk => tk.project)])].filter(
    id => projects.some(p => p.id === id) && !shownIds.includes(id),
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: 足りない物が変わったときだけ書く
  useEffect(() => {
    if (active && missing.length > 0 && settings.canChange) settings.setShown([...shownIds, ...missing])
  }, [active, missing.join("|"), settings.canChange])
  return (
    <div className={styles.panel}>
      <p className={styles.note}>{failed ? t("Could not search") : t("{n} tickets", { n: count })}</p>
      {isFiltering(filter) && <FilterBanner filter={filter} onClear={() => reset()} />}
      <Group title={t("Filter projects")}>
        {projects.map(p => (
          <FilterChip
            key={p.id}
            pressed={f.projects.includes(p.id)}
            onClick={() => change(now => ({ ...now, projects: toggled(now.projects, p.id) }))}
          >
            <EmojiText text={p.name} />
          </FilterChip>
        ))}
      </Group>
      <Group title={t("Filter tags")}>
        <FilterChip
          pressed={f.tags.includes(NO_TAGS)}
          onClick={() => change(now => ({ ...now, tags: toggled(now.tags, NO_TAGS) }))}
        >
          {t("No tag")}
        </FilterChip>
      </Group>
      {projects
        .filter(p => p.tags.length > 0)
        .map(p => (
          <Group key={p.id} title={p.name} sub>
            {p.tags.map(tag => (
              <FilterChip
                key={tag.id}
                color={tag.color}
                pressed={f.tags.includes(tag.id)}
                onClick={() => change(now => ({ ...now, tags: toggled(now.tags, tag.id) }))}
              >
                <EmojiText text={tag.name} />
              </FilterChip>
            ))}
          </Group>
        ))}
      <Group title={t("Filter stories")}>
        <FilterChip
          pressed={f.stories.includes(NO_STORY_FILTER)}
          onClick={() => change(now => ({ ...now, stories: toggled(now.stories, NO_STORY_FILTER) }))}
        >
          {t("No story")}
        </FilterChip>
      </Group>
      {projects
        .map(p => ({ p, list: storiesOf(stories, p.id) }))
        .filter(({ list }) => list.length > 0)
        .map(({ p, list }) => (
          <Group key={p.id} title={p.name} sub>
            {list.map(s => (
              <FilterChip
                key={s.id}
                pressed={f.stories.includes(s.id)}
                onClick={() => change(now => ({ ...now, stories: toggled(now.stories, s.id) }))}
              >
                {storyChoiceLabel(p.storyPrefix, s)}
              </FilterChip>
            ))}
          </Group>
        ))}
      <Group title={t("Filter priorities")}>
        <MultiChoices
          label={t("Filter priorities")}
          values={f.priorities}
          options={PRIORITIES.map(p => ({
            value: p,
            label: t(`priority ${p}`),
            icon: <ChoiceText>{t(`priority ${p}`)}</ChoiceText>,
          }))}
          onChange={priorities => change(now => ({ ...now, priorities }))}
        />
      </Group>
      <Group title={t("Filter volumes")}>
        <MultiChoices
          label={t("Filter volumes")}
          values={f.volumes}
          options={VOLUMES.map(v => ({
            value: v,
            label: t(`volume ${v}`),
            icon: <ChoiceText>{t(`volume ${v}`)}</ChoiceText>,
          }))}
          onChange={volumes => change(now => ({ ...now, volumes }))}
        />
      </Group>
    </div>
  )
}

function Group({ title, sub, children }: { title: string; sub?: boolean; children: React.ReactNode }) {
  return (
    <fieldset className={styles.group} data-sub={sub || undefined}>
      <legend className={styles.legend}>{title}</legend>
      <div className={styles.buttons}>{children}</div>
    </fieldset>
  )
}

// チケットとチケット履歴の両方から言葉を探し、当たったチケットの id を返す（上限で切れたら、続きも全部取る）
async function searchAll(search: ReturnType<typeof useWideSearch>, terms: string[]): Promise<string[]> {
  const hits = []
  for (let offset: number | undefined = 0; offset !== undefined; ) {
    const answer = await search({
      terms,
      kinds: [TICKET.id, HISTORY.id],
      limit: WIDE_SEARCH_LIMIT_MAX,
      offset,
      unlisted: "include",
    })
    hits.push(...answer.hits)
    offset = answer.next
  }
  return ticketIdsOf(hits, TICKET.id)
}
