// クラスの箱とテーブルの箱のダイアログ: 箱の追加と編集（名前、クラスはステレオタイプと抽象も。表示は「ページの設定」か簡略かフル）と、
// 行の追加と編集（属性・操作・列で入力Formが違う。操作の引数は 1 つの文字で "email: String, n: int"）。編集だけに「行を削除」がある
import { type ReactNode, useId, useState } from "react"
import {
  type MessageKey,
  NO_ITEM,
  NO_OUTERMOST,
  type ShapeAddArgs,
  type ShapeEditArgs,
  WRITTEN,
} from "../../../plugin-api"
import { type DialogProps, useItem, useMessages, usePerform } from "../../../plugin-api/ui"
import {
  ActionButton,
  Choices,
  ChoiceText,
  Dialog,
  Field,
  Form,
  InheritChoices,
  NO_CHOICE,
  rowClass,
  Switch,
  TextField,
  useOutermostOf,
} from "../../base/ui"
import { ROW_ADD, ROW_REMOVE, ROW_UPDATE, type Section, sectionOfRow } from "./actions"
import { CLASS, TABLE } from "./boxes"
import { kit } from "./kit"
import {
  ACCESSES,
  type Access,
  AttrPropsSchema,
  ColumnPropsSchema,
  type Display,
  KEYS,
  type Key,
  OpPropsSchema,
} from "./model"

function useT() {
  return useMessages(kit)
}

function Text({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>{id => <TextField id={id} value={value} onChange={e => onChange(e.target.value)} />}</Field>
  )
}

function DisplayChoices({
  value,
  onChange,
}: {
  value: Display | undefined
  onChange: (v: Display | undefined) => void
}) {
  const t = useT()
  return (
    <InheritChoices
      label={t("Display")}
      inherit={{ label: t("Page setting"), title: t("Follow the page setting") }}
      value={value ?? NO_CHOICE}
      options={[
        { value: "full", label: t("Full"), icon: <ChoiceText>{t("Full")}</ChoiceText> },
        { value: "brief", label: t("Brief"), icon: <ChoiceText>{t("Brief")}</ChoiceText> },
      ]}
      onChange={v => onChange(v === NO_CHOICE ? undefined : v)}
    />
  )
}

function BoxDialog({
  title,
  submit,
  children,
  ready = true,
  onSubmit,
  onClose,
  extra,
}: {
  title: MessageKey
  submit: MessageKey
  children: ReactNode
  ready?: boolean
  onSubmit: () => void
  onClose: () => void
  extra?: ReactNode
}) {
  const t = useT()
  const form = useId()
  return (
    <Dialog
      title={t(title)}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t(submit)}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} onSubmit={onSubmit}>
        {children}
        {extra}
      </Form>
    </Dialog>
  )
}

interface ClassLook {
  name: string
  stereotype: string
  abstract: boolean
  display?: Display
}

function ClassFields({ look, onChange }: { look: ClassLook; onChange: (l: ClassLook) => void }) {
  const t = useT()
  return (
    <>
      <Text label={t("Class name")} value={look.name} onChange={name => onChange({ ...look, name })} />
      <Text
        label={t("Stereotype")}
        value={look.stereotype}
        onChange={stereotype => onChange({ ...look, stereotype })}
      />
      <Switch label={t("Abstract")} checked={look.abstract} onChange={abstract => onChange({ ...look, abstract })} />
      <DisplayChoices value={look.display} onChange={display => onChange({ ...look, display })} />
    </>
  )
}

const classProps = (l: ClassLook) => ({ ...l, display: l.display ?? null })

export function AddClassDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  const outermost = useOutermostOf()
  const [look, setLook] = useState<ClassLook>({ name: "", stereotype: "", abstract: false })
  const add = () => {
    const { display, ...rest } = look
    if (args.place(display ? { ...rest, display } : rest) === WRITTEN) onClose()
  }
  return (
    <BoxDialog
      title={kit.message("Add class")}
      submit={kit.message("Add")}
      ready={outermost !== NO_OUTERMOST}
      onSubmit={add}
      onClose={onClose}
    >
      <ClassFields look={look} onChange={setLook} />
    </BoxDialog>
  )
}

export function EditClassDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const item = useItem(args.page, args.item, CLASS.id)
  const found = item === NO_ITEM ? undefined : item
  const [look, setLook] = useState<ClassLook | null>(null)
  if (!found) return null
  const now: ClassLook = look ?? {
    name: found.props.name,
    stereotype: found.props.stereotype,
    abstract: found.props.abstract,
    display: found.props.display,
  }
  const update = () => {
    if (args.update(classProps(now)) === WRITTEN) onClose()
  }
  return (
    <BoxDialog title={kit.message("Edit class")} submit={kit.message("OK")} onSubmit={update} onClose={onClose}>
      <ClassFields look={now} onChange={setLook} />
    </BoxDialog>
  )
}

export function AddTableDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  const t = useT()
  const outermost = useOutermostOf()
  const [name, setName] = useState("")
  const [display, setDisplay] = useState<Display | undefined>(undefined)
  const add = () => {
    if (args.place(display ? { name, display } : { name }) === WRITTEN) onClose()
  }
  return (
    <BoxDialog
      title={kit.message("Add table")}
      submit={kit.message("Add")}
      ready={outermost !== NO_OUTERMOST}
      onSubmit={add}
      onClose={onClose}
    >
      <Text label={t("Table name")} value={name} onChange={setName} />
      <DisplayChoices value={display} onChange={setDisplay} />
    </BoxDialog>
  )
}

export function EditTableDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const t = useT()
  const item = useItem(args.page, args.item, TABLE.id)
  const found = item === NO_ITEM ? undefined : item
  const [look, setLook] = useState<{ name: string; display?: Display } | null>(null)
  if (!found) return null
  const now = look ?? { name: found.props.name, display: found.props.display }
  const update = () => {
    if (args.update({ name: now.name, display: now.display ?? null }) === WRITTEN) onClose()
  }
  return (
    <BoxDialog title={kit.message("Edit table")} submit={kit.message("OK")} onSubmit={update} onClose={onClose}>
      <Text label={t("Table name")} value={now.name} onChange={name => setLook({ ...now, name })} />
      <DisplayChoices value={now.display} onChange={display => setLook({ ...now, display })} />
    </BoxDialog>
  )
}

// 行の入力Form（区画ごと）。props は行の項目（既定を埋めた形）
type RowProps = Record<string, unknown>
const START: Record<Section, RowProps> = {
  attrs: AttrPropsSchema.parse({ name: "" }),
  ops: OpPropsSchema.parse({ name: "" }),
  columns: ColumnPropsSchema.parse({ name: "" }),
}
const ACCESS_MARK: Record<Access, string> = { public: "+", private: "-", protected: "#", package: "~" }
const KEY_TEXT: Record<Key, string> = { none: "—", pk: "PK", fk: "FK", pkfk: "PK FK" }

function RowFields({ section, row, onChange }: { section: Section; row: RowProps; onChange: (r: RowProps) => void }) {
  const t = useT()
  const set = (k: string) => (v: unknown) => onChange({ ...row, [k]: v })
  const str = (k: string) => String(row[k] ?? "")
  const bool = (k: string) => row[k] === true
  if (section === "columns")
    return (
      <>
        <Choices
          label={t("Key")}
          value={row.key as Key}
          options={KEYS.map(k => ({ value: k, label: KEY_TEXT[k], icon: <ChoiceText>{KEY_TEXT[k]}</ChoiceText> }))}
          onChange={set("key")}
        />
        <Text label={t("Column name")} value={str("name")} onChange={set("name")} />
        <Text label={t("Type")} value={str("type")} onChange={set("type")} />
        <Switch label={t("NULL allowed")} checked={bool("nullable")} onChange={set("nullable")} />
      </>
    )
  return (
    <>
      <Choices
        label={t("Visibility")}
        value={row.access as Access}
        options={ACCESSES.map(a => ({
          value: a,
          label: t(VISIBILITY[a]),
          icon: <ChoiceText>{ACCESS_MARK[a]}</ChoiceText>,
        }))}
        onChange={set("access")}
      />
      <Text label={t("Name")} value={str("name")} onChange={set("name")} />
      {section === "ops" && <Text label={t("Parameters")} value={str("params")} onChange={set("params")} />}
      <Text label={section === "ops" ? t("Return type") : t("Type")} value={str("type")} onChange={set("type")} />
      <Switch label={t("Static")} checked={bool("static")} onChange={set("static")} />
      {section === "ops" && <Switch label={t("Abstract")} checked={bool("abstract")} onChange={set("abstract")} />}
    </>
  )
}

const VISIBILITY = { public: "Public", private: "Private", protected: "Protected", package: "Package" } as const

export function AddRowDialog({ args, onClose }: DialogProps<{ page: string; box: string; section: Section }>) {
  const perform = usePerform()
  const [row, setRow] = useState<RowProps>(START[args.section])
  const add = () => {
    if (perform(ROW_ADD.id, { box: args.box, section: args.section, props: row }, { page: args.page }).ok) onClose()
  }
  return (
    <BoxDialog
      title={kit.message("Add row")}
      submit={kit.message("Add")}
      ready={String(row.name ?? "").trim() !== ""}
      onSubmit={add}
      onClose={onClose}
    >
      <RowFields section={args.section} row={row} onChange={setRow} />
    </BoxDialog>
  )
}

export function EditRowDialog({ args, onClose }: DialogProps<{ page: string; box: string; row: string }>) {
  const t = useT()
  const perform = usePerform()
  const cls = useItem(args.page, args.box, CLASS.id)
  const table = useItem(args.page, args.box, TABLE.id)
  const box = (cls !== NO_ITEM ? cls : table !== NO_ITEM ? table : undefined) as
    | (Parameters<typeof sectionOfRow>[0] & Record<string, unknown>)
    | undefined
  const [edited, setEdited] = useState<RowProps | null>(null)
  const section = box ? sectionOfRow(box, args.row) : null
  const start = box && section ? (box[section] ?? []).find(r => r.id === args.row)?.props : undefined
  if (!section || !start) return null
  const row = edited ?? start
  const update = () => {
    if (perform(ROW_UPDATE.id, { box: args.box, row: args.row, props: row }, { page: args.page }).ok) onClose()
  }
  const remove = () => {
    if (perform(ROW_REMOVE.id, { box: args.box, rows: [args.row] }, { page: args.page }).ok) onClose()
  }
  return (
    <BoxDialog
      title={kit.message("Edit row")}
      submit={kit.message("OK")}
      ready={String(row.name ?? "").trim() !== ""}
      onSubmit={update}
      onClose={onClose}
      extra={
        <div className={rowClass}>
          <ActionButton danger onClick={remove}>
            {t("Delete row")}
          </ActionButton>
        </div>
      }
    >
      <RowFields section={section} row={row} onChange={setEdited} />
    </BoxDialog>
  )
}
