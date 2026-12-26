// 編集のダイアログの、見た目と軸を選ぶ所: 見た目（表・棒・折れ線・円・散布図）と、見た目ごとの軸。
// 棒・折れ線は横軸と値の列（いくつでも。数の列だけ）、円はラベルと値の列 1 つ、散布図は X・Y（数の列）と点のラベル（任意）。
// 棒と折れ線は、項目の文字が入りきらないときの扱い（飛ばす・傾ける。横の棒は飛ばすだけ）と出す文字（等間隔・多い順・選んだ行だけ。選んだ行は、行ごとの 1 列目のセルのチェックボックスで選ぶ）。
// 棒は向き、棒と円は並べ方（表の順・多い順・少ない順）と、値が 2 つ以上なら並べる値も選ぶ。
// 数字のカードは CardFields、表はセルのビジュアル（CellVisualFields）を選ぶ
import { useMessages } from "../../../../plugin-api/ui"
import { controlClass, EmojiText, Field, useScreenRegionRef } from "../../../base/ui"
import styles from "../dataset/DataDialog.module.css"
import type { Draft } from "../dataset/draft"
import { kit } from "../kit"
import { type AxesDraft, canSort, canSortBy, chooseChart, togglePicked, toggleValue, withView } from "./axes-draft"
import { CardFields } from "./CardFields"
import { CellVisualFields } from "./CellVisualFields"
import { CHART_VIEW_TITLES, CHART_VIEWS, type ChartViewKind, defaultChart, mixesCharts } from "./chart"
import { SeriesChartToggle } from "./SeriesChartToggle"

// 列の位置の select の値（選んでいなければ空）
const indexValue = (i: number | null) => (i === null ? "" : String(i))
const indexOf = (v: string) => (v === "" ? null : Number(v))

export function AxesFields({
  draft,
  axes,
  onChange,
}: {
  draft: Draft
  axes: AxesDraft
  onChange: (a: AxesDraft) => void
}) {
  const t = useMessages(kit)
  const pickedRegion = useScreenRegionRef(kit.name("chart-picked-rows"))
  const view = axes.view
  const columns = draft.columns.map((c, i) => ({ ...c, i }))
  const numbers = columns.filter(c => c.type === "number")
  const one = view === "pie" || view === "scatter"
  // 値の列ごとに棒か折れ線かを選べる見た目（縦の並びにし、2 列以上のとき列の右に切替を出す）
  const mixes = mixesCharts(view, axes.bar)
  const choose = t("Choose")
  const xTitle = view === "pie" || view === "radar" ? t("Labels") : view === "scatter" ? t("X") : t("Category axis")
  const xChoices = view === "scatter" ? numbers : columns
  return (
    <div className={styles.axes}>
      <Field label={t("Look")}>
        {id => (
          <select
            id={id}
            className={controlClass}
            value={view}
            onChange={e => onChange(withView(axes, draft, e.target.value as ChartViewKind))}
          >
            {CHART_VIEWS.map(v => (
              <option key={v} value={v}>
                {t(CHART_VIEW_TITLES[v])}
              </option>
            ))}
          </select>
        )}
      </Field>
      {view === "table" && <CellVisualFields draft={draft} axes={axes} onChange={onChange} />}
      {view === "card" && <CardFields draft={draft} axes={axes} onChange={onChange} />}
      {view !== "table" && view !== "card" && (
        <>
          <Field label={xTitle}>
            {id => (
              <select
                id={id}
                className={controlClass}
                value={indexValue(axes.x)}
                onChange={e => onChange({ ...axes, x: indexOf(e.target.value) })}
              >
                <option value="">{choose}</option>
                {xChoices.map(c => (
                  <option key={c.i} value={c.i}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {one ? (
            <Field label={view === "scatter" ? t("Y") : t("Values")}>
              {id => (
                <select
                  id={id}
                  className={controlClass}
                  value={indexValue(axes.values[0] ?? null)}
                  onChange={e => {
                    const i = indexOf(e.target.value)
                    onChange({ ...axes, values: i === null ? [] : [i] })
                  }}
                >
                  <option value="">{choose}</option>
                  {numbers.map(c => (
                    <option key={c.i} value={c.i}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : (
            <fieldset className={mixes ? styles.seriesRows : styles.values}>
              <legend>{t("Values")}</legend>
              {numbers.map(c => (
                <div key={c.i}>
                  <label>
                    <input
                      type="checkbox"
                      checked={axes.values.includes(c.i)}
                      onChange={() => onChange(toggleValue(axes, c.i))}
                    />
                    <span>
                      <EmojiText text={c.name} />
                    </span>
                  </label>
                  {mixes && axes.values.length > 1 && axes.values.includes(c.i) && (
                    <SeriesChartToggle
                      name={c.name}
                      chart={axes.looks[c.i]?.chart ?? defaultChart(view)}
                      onChange={chart => onChange(chooseChart(axes, c.i, chart))}
                    />
                  )}
                </div>
              ))}
            </fieldset>
          )}
          {view === "scatter" && (
            <Field label={t("Point labels")}>
              {id => (
                <select
                  id={id}
                  className={controlClass}
                  value={indexValue(axes.label)}
                  onChange={e => onChange({ ...axes, label: indexOf(e.target.value) })}
                >
                  <option value="">{t("None")}</option>
                  {columns.map(c => (
                    <option key={c.i} value={c.i}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          {view === "bar" && (
            <Field label={t("Direction")}>
              {id => (
                <select
                  id={id}
                  className={controlClass}
                  value={axes.bar}
                  onChange={e => onChange({ ...axes, bar: e.target.value as AxesDraft["bar"] })}
                >
                  <option value="vertical">{t("Vertical")}</option>
                  <option value="horizontal">{t("Horizontal")}</option>
                </select>
              )}
            </Field>
          )}
          {canSort(axes) && (
            <Field label={t("Order")}>
              {id => (
                <select
                  id={id}
                  className={controlClass}
                  value={axes.sort}
                  onChange={e => onChange({ ...axes, sort: e.target.value as AxesDraft["sort"] })}
                >
                  <option value="none">{t("Table order")}</option>
                  <option value="desc">{t("Largest first")}</option>
                  <option value="asc">{t("Smallest first")}</option>
                </select>
              )}
            </Field>
          )}
          {(view === "bar" || view === "line") && (
            <>
              {!(view === "bar" && axes.bar === "horizontal") && (
                <Field label={t("Crowded labels")}>
                  {id => (
                    <select
                      id={id}
                      className={controlClass}
                      value={axes.crowd}
                      onChange={e => onChange({ ...axes, crowd: e.target.value as AxesDraft["crowd"] })}
                    >
                      <option value="skip">{t("Skip some")}</option>
                      <option value="rotate">{t("Tilt")}</option>
                    </select>
                  )}
                </Field>
              )}
              <Field label={t("Labels shown")}>
                {id => (
                  <select
                    id={id}
                    className={controlClass}
                    value={axes.skip}
                    onChange={e => onChange({ ...axes, skip: e.target.value as AxesDraft["skip"] })}
                  >
                    <option value="even">{t("Evenly spaced")}</option>
                    <option value="top">{t("Largest first")}</option>
                    <option value="picked">{t("Picked rows")}</option>
                  </select>
                )}
              </Field>
              {axes.skip === "picked" && (
                <fieldset ref={pickedRegion} className={styles.picked}>
                  <legend>{t("Picked rows")}</legend>
                  {draft.rows.map((r, row) => (
                    <label key={r.id ?? row}>
                      <input
                        type="checkbox"
                        checked={axes.picked.includes(row)}
                        onChange={() => onChange(togglePicked(axes, row))}
                      />
                      <span>
                        <EmojiText text={r.cells[0] ?? ""} />
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          {canSortBy(axes) && (
            <Field label={t("Order by")}>
              {id => (
                <select
                  id={id}
                  className={controlClass}
                  value={indexValue(axes.sortBy ?? axes.values[0] ?? null)}
                  onChange={e => onChange({ ...axes, sortBy: indexOf(e.target.value) })}
                >
                  {axes.values.map(i => (
                    <option key={i} value={i}>
                      {draft.columns[i]?.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
        </>
      )}
    </div>
  )
}
