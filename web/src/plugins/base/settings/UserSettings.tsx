// 利用者の設定の並び: settings を渡せばその項目だけを、その順に見出しなしで並べる（プラグインの設定カテゴリ）。渡さなければ、機能台帳の利用者の設定の項目のうち、
// 設定画面のほかの設定カテゴリ（UI マッピングがスロット settings-categories に置いたウィジェットの settingsCategory.settings）が名指していない物を、プラグインごとに並べる
// （base の項目が先で見出しなし、ほかは見出しにプラグインの id）。
// 項目のビューがあればそれを、無ければ値の形から作った入力Form（真偽はスイッチ、選択肢はセレクトForm、数と文字はテキストForm）を出し、どちらも作れない項目は出さない。
// 変えるとコマンド settings-set を呼ぶ。コマンドが押せないときと、アクション settings-set がその項目で使えないとき（コントロールセンターが変えさせない項目）は、灰色で押せない

import {
  type ChangeEvent,
  createContext,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useState,
} from "react"
import type { SettingDef } from "../../../core/def/setting"
import { NOT_SET } from "../../../core/def/setting"
import type { MessageKey } from "../../../core/i18n/i18n"
import { splitId } from "../../../core/names"
import { userSetting } from "../../../core/settings"
import { useCommand } from "../../../ui/commands"
import { useMessages, useT } from "../../../ui/i18n"
import type { UserSettingControlProps } from "../../../ui/plugin"
import { useCatalog, useInstance, useLayout, useUiCatalog } from "../../../ui/store-context"
import { useAllowed, useSettings } from "../../../ui/view-hooks"
import { Switch } from "../dialog-host/FormParts"
import { helpOf, SettingLine } from "../dialog-host/SettingLine"
import { useOnUnmount } from "../dialog-host/useOnUnmount"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { settingOr } from "../utils/setting-or"
import { SETTINGS_SET } from "./actions"
import { SETTINGS_SET_COMMAND } from "./commands"
import { SETTINGS_CATEGORIES } from "./settings-screen"
import styles from "./UserSettings.module.css"
import { type AutoInput, autoInputOf, cappedText, maxOf } from "./user-settings"

// 囲んでいる項目の、数の上限（数の入力Form が、打った場で上限に収めるのに使う）
const MaxContext = createContext(Number.POSITIVE_INFINITY)

export function UserSettings({ settings }: { settings?: readonly string[] | undefined }) {
  const t = useMessages(kit)
  const tr = useT()
  const plugins = useInstance().plugins
  const catalog = useCatalog().core
  const views = useUiCatalog().userSettingViews
  const { values } = useSettings()
  const set = useCommand(SETTINGS_SET_COMMAND.id)
  const widgets = useUiCatalog().widgets
  const claimed = new Set(
    (useLayout().slots[SETTINGS_CATEGORIES] ?? []).flatMap(id => widgets.get(id)?.settingsCategory?.settings ?? []),
  )
  const defs = settings
    ? settings.flatMap(id => catalog.userSettings.get(id) ?? [])
    : [...catalog.userSettings.values()].filter(def => !claimed.has(def.id))
  const groups = new Map<string, ReactNode[]>()
  for (const def of defs) {
    const label = t(def.title)
    const help = helpOf(def, t)
    const value = userSetting(catalog, values, def.id)
    const onChange = (v: unknown) => set.run({ [def.id]: v === undefined ? null : v })
    const onReset = () => set.run({ [def.id]: null })
    const View = views.get(def.id)?.control
    const input = View ? null : autoInputOf(catalog, def)
    if (!View && !input) continue
    const owner = settings ? kit.id : (splitId(def.id).owner ?? "") // 項目を名指して並べるなら、見出しを付けない
    groups.set(owner, [
      ...(groups.get(owner) ?? []),
      <SettingItem key={def.id} id={def.id} max={maxOf(catalog, def)} enabled={set.enabled}>
        {View ? (
          <View
            label={label}
            help={help}
            value={value === undefined ? NOT_SET : value}
            onChange={onChange}
            onReset={onReset}
          />
        ) : (
          <SettingLine label={label} help={help}>
            {input && <AutoControl input={input} def={def} label={label} value={value} onChange={onChange} />}
          </SettingLine>
        )}
      </SettingItem>,
    ])
  }
  // 見出しはプラグインの名乗った名前（無ければ id）
  const headingOf = (owner: string) => {
    const title = plugins.find(p => p.id === owner)?.title
    return title ? tr(title) : owner
  }
  // 行は並べる側の名前の列のある並び（linesClass）に直に入れるので、プラグインごとの組を入れ物で包まない
  return [...groups].map(([owner, rows]) => (
    <Fragment key={owner}>
      {owner !== kit.id && <h4 className={styles.heading}>{headingOf(owner)}</h4>}
      {rows}
    </Fragment>
  ))
}

// 項目ごとの囲み: その項目を変えられるか（コントロールセンターが変えさせない項目でないか）を問い、変えられなければまとめて押せなくする。
// 囲みは display: contents で、行は並べる側の名前の列のある並びに直に並ぶ
function SettingItem({
  id,
  max,
  enabled,
  children,
}: {
  id: string
  max: number // 数の項目の上限（無ければ Infinity）
  enabled: boolean
  children: ReactNode
}) {
  const allowed = useAllowed(SETTINGS_SET.id, { settings: [id] })
  return (
    <fieldset className={styles.item} disabled={!enabled || !allowed.ok}>
      <MaxContext value={max}>{children}</MaxContext>
    </fieldset>
  )
}

// 値の形から作った入力Form
function AutoControl({
  input,
  def,
  label,
  value,
  onChange,
}: {
  input: AutoInput
  def: SettingDef
  label: string
  value: unknown
  onChange: (value: unknown) => void
}) {
  switch (input.kind) {
    case "switch":
      return <Switch label={label} checked={value === true} onChange={checked => onChange(checked)} />
    case "select":
      return <EnumSelect def={def} label={label} options={input.options} value={value} onChange={onChange} />
    case "number":
      return (
        <TextInput
          type="number"
          label={label}
          value={value}
          onCommit={text => onChange(text === "" ? undefined : Number(text))}
        />
      )
    case "text":
      return (
        <TextInput
          type="text"
          label={label}
          value={value}
          onCommit={text => onChange(text === "" ? undefined : text)}
        />
      )
  }
}

function EnumSelect({
  def,
  label,
  options,
  value,
  onChange,
}: {
  def: SettingDef
  label: string
  options: readonly string[]
  value: unknown
  onChange: (value: unknown) => void
}) {
  const t = useMessages(kit)
  return (
    <select
      className={styles.control}
      aria-label={label}
      value={String(value ?? "")}
      onChange={e => onChange(e.target.value)}
    >
      {value === undefined && <option value="" />}
      {options.map(o => {
        const title = def.optionTitles?.[o] as MessageKey | undefined // 文言にあることは台帳アセンブルで確かめてある（OPTION_TITLES_CHECK）
        return (
          <option key={o} value={o}>
            {title ? t(title) : o}
          </option>
        )
      })}
    </select>
  )
}

// 文字の項目のビュー: 行に、空のときに placeholder（値が無いときに効く物）を薄く出すテキストForm（空にすると値を消す）
export function TextSettingControl({
  label,
  help,
  value,
  onChange,
  onReset,
  placeholder,
}: UserSettingControlProps<string> & { placeholder?: string }) {
  return (
    <SettingLine label={label} help={help}>
      <TextInput
        type="text"
        label={label}
        value={settingOr(value, undefined)}
        placeholder={placeholder}
        onCommit={text => (text.trim() === "" ? onReset() : onChange(text.trim()))}
      />
    </SettingLine>
  )
}

// 数の項目のビュー: 行に、数字の幅のテキストForm と、その後ろに単位 unit（字・ミリ秒など）。空にすると値を消す（既定に戻る）
export function NumberSettingControl({
  label,
  help,
  value,
  onChange,
  onReset,
  unit,
}: UserSettingControlProps<number> & { unit: string }) {
  return (
    <SettingLine label={label} help={help}>
      <TextInput
        type="number"
        label={label}
        value={settingOr(value, undefined)}
        onCommit={text => (text.trim() === "" ? onReset() : onChange(Number(text)))}
      />
      <span>{unit}</span>
    </SettingLine>
  )
}

// 文字と数のテキストForm: 打っている間は書き留め、離れるか Enter か、設定画面を閉じるときに変える（断られれば今の値に戻る）。空にすると既定に戻す。
// 項目の上限を超える数を打つと、その場で上限の数にする。数として読めない字（「-」だけなど）は、変えずに今の値に戻す
function TextInput({
  type,
  label,
  value,
  placeholder,
  onCommit,
}: {
  type: "text" | "number"
  label: string
  value: unknown
  placeholder?: string | undefined
  onCommit: (text: string) => void
}) {
  const max = useContext(MaxContext)
  const [draft, setDraft] = useState<{ text: string; unreadable: boolean } | null>(null)
  const commit = () => {
    if (draft !== null && !draft.unreadable) onCommit(draft.text)
    setDraft(null)
  }
  useOnUnmount(commit, { value: draft, restore: setDraft })
  const props = {
    className: styles.control,
    "aria-label": label,
    placeholder,
    value: draft?.text ?? (value === undefined ? "" : String(value)),
    onChange: (e: ChangeEvent<HTMLInputElement>) =>
      setDraft({
        text: type === "number" ? cappedText(e.target.value, max) : e.target.value,
        unreadable: e.target.validity.badInput,
      }),
    onBlur: commit,
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter" && !e.nativeEvent.isComposing) commit()
    },
  }
  return type === "number" ? <input type="number" {...props} /> : <TextField {...props} />
}
