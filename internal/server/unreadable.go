package server

// 読めない物のフォルダ: 書庫の一番上のフォルダの 1 つ（フォルダの行 library-unreadable。storage/library.go）。今の機能台帳で読めない物は、在った所からここへ移り、
// 読めるようになると在った所へ戻る（core/library-settle.ts が決め、常駐が書く。アクションでなく、窓の履歴に入らない。認可ステップと編集ロックは掛けない）。
// 行うのは、常駐が起動したとき・機能台帳が変わったとき・テストの用意で状態を置き直したとき（ふつうの書き込みのあとは行わない）。
// 中の物は書庫に入らない: 窓とエンジンの書庫（core の readLibrary）に入らず、AI の MCP 公開ツールと CLI にも出さない（名指されたら、無い物として断る）。
// アクションは、中の物の行と読めない物のフォルダの行を変えられない（perform の書き込みの守り）。中の物に利用者ができるのは、完全に消す事だけ

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"slices"

	"github.com/umaxyon/matomezu/internal/engine"
	"github.com/umaxyon/matomezu/internal/plugin"
	"github.com/umaxyon/matomezu/internal/storage"
)

// inUnreadable は、エントリ id が、読めない物のフォルダの中（何段下でも）に在るか（h.mu を持って呼ぶ）
func (h *Hub) inUnreadable(id string) bool {
	return slices.Contains(h.foldersAbove(id), storage.UnreadableID)
}

// unshown は、エントリ id が、書庫の画面と AI の一覧に出ない一番上のフォルダ（バックヤード）の中に在るか（h.mu を持って呼ぶ）
func (h *Hub) unshown(id string) bool {
	return slices.ContainsFunc(h.foldersAbove(id), func(at string) bool { return storage.IsUnshownTopRole(h.folders[at].role) })
}

// outOfSight は、エントリ id が、AI と CLI に見せない物か: ゴミ箱の中か、読めない物のフォルダの中に在るか、確かめる関数が開けないとしたブック（読めないブック）か、その中に在るか、
// 隠しページ（ページメタの hidden。中身は在るが、無い物として扱う）か、中が隠しページだけのブックの外のバインダ（hiddenOnlyBinder）か（h.mu を持って呼ぶ）
func (h *Hub) outOfSight(id string) bool {
	if h.catalogHidden[id] || h.bookWarnings[id].Unreadable || h.pages[id].hidden || h.hiddenOnlyBinder(id) {
		return true
	}
	for _, at := range h.foldersAbove(id) {
		if at == storage.TrashID || at == storage.UnreadableID || h.catalogHidden[at] || h.bookWarnings[at].Unreadable {
			return true
		}
	}
	return false
}

// hiddenOnlyBinder は、id がブックの外のバインダ（書庫ホームかフォルダの直下）で、中が隠しページだけか（ブックの外のバインダは空にならないので、ページを全部消したときと同じく、無い物として扱う。h.mu を持って呼ぶ）
func (h *Hub) hiddenOnlyBinder(id string) bool {
	f, ok := h.folders[id]
	if !ok || f.role != storage.RoleBinder || len(f.entries) == 0 || !h.folders[h.places[id]].isOpen() {
		return false
	}
	for _, e := range f.entries {
		if !h.pages[e].hidden {
			return false
		}
	}
	return true
}

// allRows は、置き場所の行の全部（ページとフォルダの本文。id の順。h.mu を持って呼ぶ）
func (h *Hub) allRows() (pages, folders []json.RawMessage) {
	pages = make([]json.RawMessage, 0, len(h.pages))
	for _, id := range slices.Sorted(maps.Keys(h.pages)) {
		pages = append(pages, h.pages[id].body)
	}
	folders = make([]json.RawMessage, 0, len(h.folders))
	for _, id := range slices.Sorted(maps.Keys(h.folders)) {
		folders = append(folders, h.folders[id].body)
	}
	return pages, folders
}

// settleLibrary は、書庫を今の機能台帳に合わせて整える: 読めない物を読めない物のフォルダへ移し、読めるようになった物を在った所へ戻し、足りないシステムフォルダを足して決めた順に並べ、
// 名前の重なりに番号を付ける（core/library-settle.ts の settleLibrary が決める。1 回の書き込みで）。
// quiet なら窓に知らせない（起動の途中・窓が読み直す所）。そうでなければ、変えた行を changed で知らせる。
// 移した・戻した物、足したシステムフォルダ、名前に番号を付けた物と、読めない物の warning（W032）が変わったときは、常駐のログに書く。失敗は止めず、失敗している間は warning（W033）を持つ
// 返すのは、移した物を訳（番号と無いタイプと原因の定義のプラグイン）ごとに数えた物と、戻した物の数と、版を移し替えたページの数（窓が読み直したあとに知らせるため。失敗したときは何も移っていない）
// timedOut は、整える計算が時間切れのときだけの error（W033 は、ほかの失敗と同じく持つ）
// （h.mu を持って呼ぶか、起動の途中で呼ぶ）
func (h *Hub) settleLibrary(quiet bool) (moved []MovedCount, returned int, migrated []engine.Migrated, timedOut error) {
	pages, folders := h.allRows()
	done, err := h.engine.SettleLibrary(pages, folders, h.settings, stamp(), settleSource{hubSource{h}})
	if err != nil {
		h.holdSettleFailure("engine", err)
		if !errors.Is(err, engine.ErrTimedOut) {
			err = nil
		}
		return nil, 0, nil, err
	}
	if done.Broken {
		h.holdSettleFailure("broken", nil)
		return nil, 0, nil, nil
	}
	if err := h.writeUnreadable(done.Pages, done.Folders, done.Records, quiet); err != nil {
		h.holdSettleFailure("write", err)
		return nil, 0, nil, nil
	}
	h.settleWarning = engine.Warning{}
	h.unreadableOwners = done.Owners
	for _, m := range done.Moved {
		fmt.Fprintln(os.Stderr, "moved to the unreadable folder:", m.ID, m.Code)
	}
	for _, id := range done.Returned {
		fmt.Fprintln(os.Stderr, "back from the unreadable folder:", id)
	}
	for _, id := range done.Purged {
		fmt.Fprintln(os.Stderr, "removed from the unreadable folder (its backyard has a book of the same work key):", id)
	}
	for _, a := range done.Added {
		fmt.Fprintln(os.Stderr, "added the system folder:", a.SystemFolder, a.ID)
	}
	for _, n := range done.Numbered {
		fmt.Fprintf(os.Stderr, "the title of %s was taken in its folder; it is now %q\n", n.ID, n.Title)
	}
	for _, m := range done.Migrated {
		fmt.Fprintf(os.Stderr, "moved %d page(s) to the version of the definitions of %s\n", m.Pages, m.Plugin)
	}
	holdLine(&h.unreadableWarning, done.Warning)
	return movedCounts(done.Moved, done.Owners), len(done.Returned), done.Migrated, nil
}

// TakeStartMigrated は、起動したときに版を移し替えたページの数を返し、忘れる（最初にデータを読んだ、利用者の窓だけが知らせる）。
// client が利用者の窓の id でない読み（ビジターの窓・裏窓・つながる前の確かめ）には返さず、取っておく
func (h *Hub) TakeStartMigrated(client string) []engine.Migrated {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.clients[client] == nil {
		return nil
	}
	m := h.startMigrated
	h.startMigrated = nil
	return m
}

// MovedCount は、読めない物のフォルダへ移した物の、訳ごとの数（訳は番号 Code と、W027 なら無いタイプ Type と、原因の定義のプラグイン Owners）
type MovedCount struct {
	Code   string   `json:"code"`
	Type   string   `json:"type,omitempty"`
	Owners []string `json:"owners,omitempty"`
	Count  int      `json:"count"`
}

// movedCounts は、移した物 moved を訳ごとに数えた物（訳が初めて出た順）。owners は、読めない物のフォルダの直下の物の id → 原因の定義のプラグイン
func movedCounts(moved []engine.Moved, owners map[string][]string) []MovedCount {
	counts := []MovedCount{}
	for _, m := range moved {
		own := owners[m.ID]
		i := slices.IndexFunc(counts, func(c MovedCount) bool {
			return c.Code == m.Code && c.Type == m.Type && slices.Equal(c.Owners, own)
		})
		if i < 0 {
			counts = append(counts, MovedCount{Code: m.Code, Type: m.Type, Owners: own})
			i = len(counts) - 1
		}
		counts[i].Count++
	}
	return counts
}

// PurgeUnreadable は、画面が頼んだ、読めない物のフォルダの直下の物 id を完全に消す（purgeUnreadable）。直下に無ければ false（ほかの窓が先に消したなど。何も書かない）
func (h *Hub) PurgeUnreadable(id string) (bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.purgeUnreadable(id)
}

// MovedIfOff は、画面が頼んだ、追加プラグイン ids を無効にしたら読めない物のフォルダへ移る物（移す順。書かない。今の設定で無効の物はもとから無効として数える）と、
// それで依存先が足りなくなって止まる、今動いている追加プラグイン stops（id の順。推移的に）。
// ids を無効にすると依存先が足りなくなる物と、もとから依存先が足りない物も無効として数える。
// broken なら、読めない物のフォルダの行が形に合わず、何も移らない。組むのに時間が掛かるので、行と設定を写してから h.mu を離して組む
func (h *Hub) MovedIfOff(ids []string) (moved []engine.MovedUnit, broken bool, stops []string, err error) {
	h.mu.Lock()
	ifOff, err := h.ifOffInputs(ids)
	h.mu.Unlock()
	if err != nil {
		return nil, false, nil, err
	}
	return ifOff.count(h.engine)
}

// IfUninstalled は、画面が頼んだ、入れた追加プラグイン id をアンインストールしたら変わる物（書かない）: 読めない物のフォルダへ移る物と止まる物（MovedIfOff と同じ）と、
// 消えるアノテーションの数（UninstallPlugin が消す物と同じ道で数える）。
// 入れていない id は errNoPlugin（UninstallPlugin と同じく断る）。数える物は、1 回 h.mu を持つ間に写す
func (h *Hub) IfUninstalled(id string) (moved []engine.MovedUnit, broken bool, stops []string, annotations int, err error) {
	root, err := h.installRoot()
	if err != nil {
		return nil, false, nil, 0, err
	}
	dir, err := plugin.InstallDir(root, id)
	if err != nil {
		return nil, false, nil, 0, err
	}
	if _, err := os.Stat(dir); err != nil {
		return nil, false, nil, 0, fmt.Errorf("%w %q installed", errNoPlugin, id)
	}
	h.mu.Lock()
	kept, err := h.annotationsWithout(id)
	if err == nil {
		annotations, err = h.annotationsGone(kept)
	}
	if err == nil {
		var held int
		held, err = h.heldAnnotationsGone(id)
		annotations += held
	}
	var ifOff ifOffInputs
	if err == nil {
		ifOff, err = h.ifOffInputs([]string{id})
	}
	h.mu.Unlock()
	if err != nil {
		return nil, false, nil, 0, err
	}
	moved, broken, stops, err = ifOff.count(h.engine)
	return moved, broken, stops, annotations, err
}

// annotationsGone は、ページごとのアノテーションの並びを kept（annotationsWithout の物）にしたら消える数（h.mu を持って呼ぶ）
func (h *Hub) annotationsGone(kept map[string]json.RawMessage) (int, error) {
	gone := 0
	for page, without := range kept {
		n, err := goneFrom(h.annotations[page], without)
		if err != nil {
			return 0, err
		}
		gone += n
	}
	return gone, nil
}

// goneFrom は、アノテーションの並び before を after にしたら消える数
func goneFrom(before, after json.RawMessage) (int, error) {
	var b, a []json.RawMessage
	if err := json.Unmarshal(before, &b); err != nil {
		return 0, err
	}
	if err := json.Unmarshal(after, &a); err != nil {
		return 0, err
	}
	return len(b) - len(a), nil
}

// heldAnnotationsGone は、プラグイン id が足した種類のアノテーションを除いたら、レコードとブック・ブックの外のバインダから消える数（UninstallPlugin と同じ道で数える。h.mu を持って呼ぶ）
func (h *Hub) heldAnnotationsGone(id string) (int, error) {
	gone := 0
	err := h.heldAnnotationsKept(&storage.Batch{}, func(_ heldOn, body json.RawMessage) (json.RawMessage, bool, error) {
		without, changed, err := h.engine.AnnotationsWithout(id, body)
		if err != nil || !changed {
			return without, changed, err
		}
		n, err := goneFrom(body, without)
		gone += n
		return without, changed, err
	})
	return gone, err
}

// ifOffInputs は、追加プラグインを無効にしたら移る物を数えるのに、h.mu を持つ間に写した物: 行・設定・無効として数える id・止まる物
type ifOffInputs struct {
	pages, folders []json.RawMessage
	settings       json.RawMessage
	off, stops     []string
}

// ifOffInputs は、追加プラグイン ids を無効にしたら移る物を数える材料を写す（h.mu を持って呼ぶ）
func (h *Hub) ifOffInputs(ids []string) (ifOffInputs, error) {
	pages, folders := h.allRows()
	unmet, err := h.unmetIfOff(h.plugins, ids)
	if err != nil {
		return ifOffInputs{}, err
	}
	in := ifOffInputs{pages: pages, folders: folders, settings: h.settingsForPlugins(), off: slices.Clone(ids), stops: []string{}}
	for _, id := range slices.Sorted(maps.Keys(unmet)) {
		if slices.Contains(in.off, id) {
			continue
		}
		in.off = append(in.off, id)
		if slices.ContainsFunc(h.plugins, func(b *plugin.Bundle) bool { return b.Manifest.ID == id }) && !slices.Contains(h.disabled, id) {
			in.stops = append(in.stops, id)
		}
	}
	return in, nil
}

// count は、写した材料で移る物を組んで数える（時間が掛かるので h.mu を持たずに呼ぶ）
func (in ifOffInputs) count(e *engine.Engine) (moved []engine.MovedUnit, broken bool, stops []string, err error) {
	moved, broken, err = e.MovedIfOff(in.off, in.pages, in.folders, in.settings, stamp())
	return moved, broken, in.stops, err
}

// PageUsers は、画面が頼んだ、ページ ids のそれぞれを使っている見える所のページ（完全に消す前の確かめ。書かない）。
// 全部のページを見るので、行を写してから h.mu を離して引く
func (h *Hub) PageUsers(ids []string) (engine.PageUsers, error) {
	h.mu.Lock()
	pages, folders := h.allRows()
	h.mu.Unlock()
	return h.engine.PageUsers(pages, folders, ids)
}

// purgeUnreadable は、読めない物のフォルダの直下の物 id を、中の物の行とページのアノテーションごと置き場所から消す（ほかのフォルダも持つ行は消さない。窓に知らせる）。
// 直下に無ければ false（h.mu を持って呼ぶ）
func (h *Hub) purgeUnreadable(id string) (bool, error) {
	pages, folders := h.allRows()
	done, found, err := h.engine.PurgedRows(pages, folders, id, hubSource{h})
	if err != nil || !found {
		return false, err
	}
	if err := h.writeUnreadable(done.Pages, done.Folders, done.Records, false); err != nil {
		return false, err
	}
	holdLine(&h.unreadableWarning, done.Warning)
	return true, nil
}

// writeUnreadable は、書庫を整える（settleLibrary）・読めない物を消す行の変わり pages・folders と、消えるエントリに結び付くレコードを消す変わり records を、perform と同じ書き込みで 1 回に書く（quiet なら窓に知らせない）。
// 変わるブック（並びを変えたブック・消すブック）は組み直して確かめ直し、消すページのアノテーションも消す（h.mu を持って呼ぶ）
func (h *Hub) writeUnreadable(pages, folders []engine.RowChange, records []engine.RecordChange, quiet bool) error {
	if len(pages) == 0 && len(folders) == 0 {
		return nil
	}
	out := engine.Output{OK: true, Pages: pages, Folders: folders, Records: records, Annotations: map[string]json.RawMessage{}}
	for _, c := range folders {
		if f, ok := h.folders[c.ID]; ok && f.isBook() {
			out.Books = append(out.Books, c.ID)
		}
	}
	for _, c := range pages {
		if _, has := h.annotations[c.ID]; c.Removed && has {
			out.Annotations[c.ID] = json.RawMessage("[]")
		}
	}
	plan, err := h.planWrites(out, "", "", stamp(), "")
	if err != nil {
		return err
	}
	if plan == nil {
		return fmt.Errorf("the rows to write are already in the world")
	}
	plan.quiet = quiet
	if err := h.store.Apply(plan.batch); err != nil {
		return err
	}
	h.applyWrites(plan, out, Perform{}, "host", "") // 常駐が自分で行った書き込み（窓は by が無い・違う知らせを受けない）
	return nil
}

// sharedWithUnreadable は、読めない物のフォルダの中のフォルダ（移ったブックなど）が並びに持つのに、置き場所の表 entries ではほかのフォルダに入っている行の id → それを持つ中のフォルダの id
// （読めないブック W006 が、ほかのブックと id を分け合っている行。h.mu を持って呼ぶ）
func (h *Hub) sharedWithUnreadable() map[string]string {
	out := map[string]string{}
	for _, id := range slices.Sorted(maps.Keys(h.folders)) {
		if !h.inUnreadable(id) {
			continue
		}
		for _, e := range h.folders[id].contained() {
			if h.places[e] != id {
				out[e] = id
			}
		}
	}
	return out
}

// withoutSharedRemovals は、out から、読めない物のフォルダの中の物も持つ行 shared を消す変わりを除いた物（読めるブックを消しても、移ったブックが持つ行は残す）
func withoutSharedRemovals(out engine.Output, shared map[string]string) engine.Output {
	if len(shared) == 0 {
		return out
	}
	kept := func(changes []engine.RowChange) []engine.RowChange {
		return slices.DeleteFunc(slices.Clone(changes), func(c engine.RowChange) bool { return c.Removed && shared[c.ID] != "" })
	}
	out.Pages, out.Folders = kept(out.Pages), kept(out.Folders)
	return out
}

// keepSharedPlaces は、plan が置き場所の表 entries から外す行のうち、読めない物のフォルダの中の物も持つ行 shared を、それを持つ中のフォルダに入れ直す
func keepSharedPlaces(plan *writePlan, shared map[string]string) {
	for i, e := range plan.batch.Entries {
		if f := shared[e.ID]; f != "" && e.Folder == "" {
			plan.batch.Entries[i].Folder = f
		}
	}
}

// touchesUnreadable は、out が、読めない物のフォルダの行か、その中の物の行に触れるか（アクションは触れられない決まりの、エンジンの後ろの守り。Perform が断る。h.mu を持って呼ぶ）
func (h *Hub) touchesUnreadable(out engine.Output) bool {
	for _, c := range out.Pages {
		if h.inUnreadable(c.ID) {
			return true
		}
	}
	for _, c := range out.Folders {
		if c.ID == storage.UnreadableID || h.inUnreadable(c.ID) {
			return true
		}
	}
	return false
}
