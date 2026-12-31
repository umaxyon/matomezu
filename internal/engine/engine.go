// Package engine は、画面と同じアクションを、ホストのエンジン（engine.js）で常駐の中で行う。
//
// engine.js は web/src/engine/engine.ts をまとめたもの（bun run build:engine。作り直して差分が無いことはテストが見張る）。
// goja で動かす。goja の実行環境は同時に使えないので、1 つを鍵で守って順に使う。
// 追加プラグインは、変換した JS（internal/plugin）を同じ実行環境で動かして受け取り、ビルトインプラグインに足して組み直す（UseFor）。
package engine

import (
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/dop251/goja"
	"github.com/umaxyon/matomezu/internal/plugin"
)

//go:embed engine.js
var source string

// compiled は、engine.js を一度だけコンパイルした物（goja の Program は書き換わらないので、実行環境ごとに使い回せる。New のたびのコンパイルを省く）
var compiled = sync.OnceValues(func() (*goja.Program, error) {
	return goja.Compile("engine.js", source, false)
})

// builtinAI は、ビルトインプラグインだけの組で MCP 公開ツールの actions が返す物（New の時の組。engine.js だけで決まるので、プロセスで 1 つを最初の New で作って使い回す。作れなかった時は覚えず、次の New がまた作る）
var builtinAI struct {
	mu sync.Mutex
	v  json.RawMessage
}

// builtinAICatalog は builtinAI を返す（まだ無ければ read で作って覚える。read が投げれば覚えずにそのまま投げる）
func builtinAICatalog(read func() string) json.RawMessage {
	builtinAI.mu.Lock()
	defer builtinAI.mu.Unlock()
	if builtinAI.v == nil {
		builtinAI.v = json.RawMessage(read())
	}
	return builtinAI.v
}

// Print は、埋め込んだ engine.js の印（PrintOf）
func Print() string {
	return PrintOf([]byte(source))
}

// PrintOf は、engine.js の中身 b の印: sha256 の頭 12 桁（server.WebPrint と同じ桁）。開発の常駐が、リポジトリの engine.js より前に作った物かを見比べるのに使う
func PrintOf(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])[:12]
}

// Engine は読み込んだホストのエンジン（engine.js）
type Engine struct {
	mu             sync.Mutex
	vm             *goja.Runtime
	rows           map[string]json.RawMessage              // 行っている間だけある、その回に鍵で渡した行（行の鍵 → 本文。keyedRows）
	limit          time.Duration                           // 口（lock）の 1 回の計算を待つ時間（New が ReadTimeoutSec にする。テストが短くする）
	addedCode      map[string]string                       // 動かした追加プラグインのコードの名前（フォルダ） → プラグインの id（打ち切った計算がどのプラグインの物かを見る）
	source         Source                                  // 行っている間だけある、レコードを引く口（PerformWith）
	staged         Staged                                  // 読んだアーカイブを確かめる間だけある、その中のレコードを引く口（archive.go）
	assemblies     atomic.Int64                            // 機能台帳を組み直した回数（Assemblies）
	bookOf         func(id string) (json.RawMessage, bool) // 参加の文を組む間だけある、書庫のブック（組んだ物）を引く口（JoinedBriefing）
	kinds          func() string
	aiRows         func(string, string) string
	aiFulls        func(string, string) string
	keysOf         func(string, string) string
	searchOf       func(string, string) string
	parentsOf      func(string, string) string
	perform        func(string) string
	readAI         func() string
	check          func(string) string
	checkOutside   func(string) string
	checkTree      func(string, string) string
	lines          func(string) string
	settings       func(string) string
	visitorSet     func(string) string
	visitorShown   func(string) string
	notes          func(string) string
	without        func(string, string) string
	pluginsOff     func(string, string, bool) string
	mappingCleared func(string) string
	talk           func() string
	metaRow        func(string) string
	join           func() string
	joinArgNames   func() string
	end            func() string
	hosts          func() string
	unattended     func() string
	alive          func(string, string, string, float64) bool
	lapsesAt       func(string, string) float64
	updateCheck    func(string) bool
	developerLogOn func(string) bool
	hostSettings   func(string) string
	assetsInUse    func(string, string, string, string) string
	assetPages     func(string, string) string
	pageUsers      func(string, string, string) string
	needs          func(string, string) string
	idPaths        func(string, string) string
	roles          func() string
	aiRecords      func(string, string, string, string) string
	recordBooks    func(string, string, string) string
	sysFolders     func() string
	settle         func(string, string, string, string) string
	movedIfOff     func(string, string, string, string, string) string
	settleFail     func(string) string
	purge          func(string, string, string) string
	archiveScope   func(string, string, string) string
	packedForMail  func(string) string
	stagedRecords  func(string) string
	stagedPages    func(string) string
	stagedBooks    func(string) string
	booksUsing     func(string) string
	stagedScope    func(string) string
	archivePreview func(string) string
	archiveImport  func(string) string
	records        func(string) string
	matchRecords   func(string) string
	matchCopies    func(string, string) string
	joinedMsg      func(string, string, string) string
	openChoice     func(string, string) string
	workTitle      func(string, string, string, string) string
	leftTitle      func(string, string, string) string
	isChosenAdmin  func(string) bool
	myWorkdesk     func(string, string) string
	instructions   func(string, string, string, string) string
	briefing       func(string, string, string, int, string) string
	handoffDue     func(string) string
	activities     func(string) string
	stall          func(string, string, float64, string) string
	mergeNudge     func(string, string, string) string
	worktreeNudge  func(string, string) string
	goOnNudge      func(string, string) string
	showRefusal    func(string) string
	catalogRows    func(string, string) string
	catalogRuns    func(string, string) string
	waitNudges     func(string, float64) string
	workKey        func(string) string
	live           func(string, string, string, string, string) string
	sentTo         func(string, string) string
	forAI          func(string) string
	forAIRecords   func(string) string
	forAIBooks     func(string) string
	briefs         func(string) string
	placed         func(string) string
	aiPage         func(string, string, string, string) string
	aiBinderBg     func(string) string
	backgroundIDs  func(string) string
	pageOutline    func(string, string, string, string) string
	pageLook       func(string, string, string, string) string
	item           func(string, string, string, string, string) string
	use            goja.Callable
	disabledFor    goja.Callable
	builtin        []string // ビルトインプラグインの id
	enabled        func() string
	disabled       []string
	warned         []string // 定義の warning のあるプラグイン（今の組の物）
	// 依存先だけで組めると確かめが通った物の鍵（closureKey）。同じコードの組は、UseFor のたびに確かめ直さない
	checkedClosures map[string]bool
	ranAdded        bool // 追加プラグインの入口のコードを一度でも動かしたか
	withAdded       bool // 今の組に追加プラグインがあるか（無効で組んだ物も数える）
	aiCatalog       json.RawMessage
	modules         plugin.Modules
	warnings        []Warning
}

// New はホストのエンジン（engine.js）を読み込む
func New() (*Engine, error) {
	vm := goja.New()
	if err := vm.Set("crypto", map[string]any{"randomUUID": randomUUID}); err != nil {
		return nil, err
	}
	prog, err := compiled()
	if err != nil {
		return nil, fmt.Errorf("engine.js: %w", err)
	}
	if _, err := vm.RunProgram(prog); err != nil {
		return nil, fmt.Errorf("engine.js: %w", err)
	}
	e := &Engine{vm: vm, limit: ReadTimeoutSec * time.Second}
	if err := e.setStagedReads(); err != nil {
		return nil, err
	}
	// engine.js が行っている間にレコードを引く口（行っていない間と、口を渡されていないときは、何も無いと答える）
	if err := vm.Set("matomezuHostRecord", func(subject, id string) string {
		if e.source == nil {
			return ""
		}
		body, ok := e.source.Record(subject, id)
		if !ok {
			return ""
		}
		return string(body)
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、レコードが在るかを引く口（中身を開けない）
	if err := vm.Set("matomezuHostHasRecord", func(subject, id string) bool {
		return e.source != nil && e.source.HasRecord(subject, id)
	}); err != nil {
		return nil, err
	}
	// engine.js が、鍵だけで受けた行のうち覚えに無い物の本文を引く口（鍵の並びの JSON → 同じ順の、頭から入る分だけの本文の並びの JSON）
	if err := vm.Set("matomezuHostRows", func(keys string) string { return rowBodies(e.rows, keys) }); err != nil {
		return nil, err
	}
	// engine.js が行っている間と AI に見せる間に書庫のページを引く口（ページの JSON。口を渡されていないときと、無いページは空の文字）
	if err := vm.Set("matomezuHostPage", func(id string) string {
		if e.source == nil {
			return ""
		}
		body, ok := e.source.Page(id)
		if !ok {
			return ""
		}
		return string(body)
	}); err != nil {
		return nil, err
	}
	// engine.js が参加の文を組んでいる間に書庫のブックを引く口（組んだブックの JSON。組んでいない間と、無いブックは空の文字）
	if err := vm.Set("matomezuHostBook", func(id string) string {
		if e.bookOf == nil {
			return ""
		}
		body, ok := e.bookOf(id)
		if !ok {
			return ""
		}
		return string(body)
	}); err != nil {
		return nil, err
	}
	// レコードを引く口を今渡されているか（渡されていない間の「無い」は、無いのか分からないのかを見分けられないので）
	if err := vm.Set("matomezuHostReads", func() bool { return e.source != nil }); err != nil {
		return nil, err
	}
	if err := vm.Set("matomezuHostFind", func(subject, where string, keysOnly bool) string {
		if e.source == nil {
			return "{}"
		}
		b, err := json.Marshal(e.source.Find(subject, json.RawMessage(where), keysOnly))
		if err != nil {
			return "{}"
		}
		return string(b)
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、全部のページのアノテーションを引く口（ページの id → 並びの JSON。行っていない間と、口を渡されていないときは、何も無いと答える）
	if err := vm.Set("matomezuHostAnnotations", func() string {
		if e.source == nil {
			return "{}"
		}
		b, err := json.Marshal(e.source.Annotations())
		if err != nil {
			return "{}"
		}
		return string(b)
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、ページ id が書庫のどこか（ゴミ箱・読めない物のフォルダの中も）に在るかを引く口（行っていない間と、口を渡されていないときは、在ると答える）
	if err := vm.Set("matomezuHostHasPage", func(id string) bool {
		if e.source == nil {
			return true
		}
		_, ok := e.source.Page(id)
		return ok
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、アセット id がこのホストに在るかを引く口（行っていない間と、口を渡されていないときは、在ると答える）
	if err := vm.Set("matomezuHostAsset", func(id string) bool {
		if e.source == nil {
			return true
		}
		return e.source.HasAsset(id)
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、運搬ファイル id がこのホストに在るかと、その中身を引く口（行っていない間と、口を渡されていないときは、在ると答え、中身は空）
	if err := vm.Set("matomezuHostHasCarryFile", func(id string) bool {
		return e.source == nil || e.source.HasCarryFile(id)
	}); err != nil {
		return nil, err
	}
	if err := vm.Set("matomezuHostCarryFile", func(id string) string {
		if e.source == nil {
			return ""
		}
		return e.source.CarryFile(id)
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、レコード 1 件のアノテーションを引く口（並びの JSON。無ければ、行っていない間と口を渡されていないときも、空の文字）
	if err := vm.Set("matomezuHostRecordAnnotations", func(subject, id string) string {
		if e.source == nil {
			return ""
		}
		return string(e.source.RecordAnnotations(subject, id))
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、アノテーションの有るレコードの全部を引く口（{subject, id, annotations} の並びの JSON。行っていない間と、口を渡されていないときは、空の並び）
	if err := vm.Set("matomezuHostAllRecordAnnotations", func() string {
		if e.source == nil {
			return "[]"
		}
		b, err := json.Marshal(e.source.AllRecordAnnotations())
		if err != nil {
			return "[]"
		}
		return string(b)
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、ブック（ブックの外のバインダも）1 つのアノテーションを引く口（並びの JSON。無ければ、行っていない間と口を渡されていないときも、空の文字）
	if err := vm.Set("matomezuHostBookAnnotations", func(id string) string {
		if e.source == nil {
			return ""
		}
		return string(e.source.BookAnnotations(id))
	}); err != nil {
		return nil, err
	}
	// engine.js が行っている間に、アノテーションの有るブック・ブックの外のバインダの全部を引く口（id → 並びの JSON。行っていない間と、口を渡されていないときは、何も無いと答える）
	if err := vm.Set("matomezuHostAllBookAnnotations", func() string {
		if e.source == nil {
			return "{}"
		}
		b, err := json.Marshal(e.source.AllBookAnnotations())
		if err != nil {
			return "{}"
		}
		return string(b)
	}); err != nil {
		return nil, err
	}
	// engine.js の関数を Go の関数として受け取る（JS の名前 → 受け先）
	for _, f := range []struct {
		name string
		to   any
	}{
		{"matomezuKinds", &e.kinds},
		{"matomezuAiRows", &e.aiRows},
		{"matomezuAiFulls", &e.aiFulls},
		{"matomezuKeysOf", &e.keysOf},
		{"matomezuSearchTextsOf", &e.searchOf},
		{"matomezuParentsOf", &e.parentsOf},
		{"matomezuPerform", &e.perform},
		{"matomezuAiCatalog", &e.readAI},
		{"matomezuCheckBooks", &e.check},
		{"matomezuCheckOutsidePages", &e.checkOutside},
		{"matomezuCheckLibrary", &e.checkTree},
		{"matomezuWarningLines", &e.lines},
		{"matomezuReadSettings", &e.settings},
		{"matomezuVisitorSettings", &e.visitorSet},
		{"matomezuVisitorShown", &e.visitorShown},
		{"matomezuCheckAnnotations", &e.notes},
		{"matomezuAnnotationsWithout", &e.without},
		{"matomezuSettingsWithPluginsOff", &e.pluginsOff},
		{"matomezuSettingsWithMappingChangesCleared", &e.mappingCleared},
		{"matomezuAiAnnotations", &e.forAI},
		{"matomezuAiRecordAnnotations", &e.forAIRecords},
		{"matomezuAiBookAnnotations", &e.forAIBooks},
		{"matomezuAiBriefs", &e.briefs},
		{"matomezuAiPlaced", &e.placed},
		{"matomezuAiPage", &e.aiPage},
		{"matomezuAiBinderBackground", &e.aiBinderBg},
		{"matomezuAiBackgroundIds", &e.backgroundIDs},
		{"matomezuAiPageOutline", &e.pageOutline},
		{"matomezuAiPageLook", &e.pageLook},
		{"matomezuAiItem", &e.item},
		{"matomezuTalkActions", &e.talk},
		{"matomezuPageMetaRow", &e.metaRow},
		{"matomezuJoinActions", &e.join},
		{"matomezuJoinArgNames", &e.joinArgNames},
		{"matomezuEndActions", &e.end},
		{"matomezuHostActions", &e.hosts},
		{"matomezuUnattendedReceivers", &e.unattended},
		{"matomezuParticipantAlive", &e.alive},
		{"matomezuParticipantLapsesAt", &e.lapsesAt},
		{"matomezuUpdateCheck", &e.updateCheck},
		{"matomezuDeveloperLogOn", &e.developerLogOn},
		{"matomezuHostSettings", &e.hostSettings},
		{"matomezuAssetsInUse", &e.assetsInUse},
		{"matomezuAssetPages", &e.assetPages},
		{"matomezuPageUsers", &e.pageUsers},
		{"matomezuCheckRecords", &e.records},
		{"matomezuMatchRecordVersions", &e.matchRecords},
		{"matomezuMatchPageCopies", &e.matchCopies},
		{"matomezuSystemFolders", &e.sysFolders},
		{"matomezuSettleLibrary", &e.settle},
		{"matomezuSettleFailed", &e.settleFail},
		{"matomezuMovedIfOff", &e.movedIfOff},
		{"matomezuPurgedRows", &e.purge},
		{"matomezuArchiveScope", &e.archiveScope},
		{"matomezuPackedForMail", &e.packedForMail},
		{"matomezuArchiveStagedRecords", &e.stagedRecords},
		{"matomezuArchiveStagedPages", &e.stagedPages},
		{"matomezuArchiveStagedBooks", &e.stagedBooks},
		{"matomezuArchiveBooksUsing", &e.booksUsing},
		{"matomezuArchiveStagedScope", &e.stagedScope},
		{"matomezuArchivePreview", &e.archivePreview},
		{"matomezuArchiveImport", &e.archiveImport},
		{"matomezuSubjectRoles", &e.roles},
		{"matomezuAiRecords", &e.aiRecords},
		{"matomezuRecordBooks", &e.recordBooks},
		{"matomezuActionNeeds", &e.needs},
		{"matomezuActionIdPaths", &e.idPaths},
		{"matomezuJoinedText", &e.joinedMsg},
		{"matomezuOpenChoice", &e.openChoice},
		{"matomezuWorkTitle", &e.workTitle},
		{"matomezuLeftTitle", &e.leftTitle},
		{"matomezuIsChosenAdminWorkroom", &e.isChosenAdmin},
		{"matomezuMyWorkdesk", &e.myWorkdesk},
		{"matomezuNoticeInstructions", &e.instructions},
		{"matomezuJoinedBriefing", &e.briefing},
		{"matomezuHandoffDue", &e.handoffDue},
		{"matomezuWorkroomActivities", &e.activities},
		{"matomezuWorkroomStall", &e.stall},
		{"matomezuWorkroomMergeNudge", &e.mergeNudge},
		{"matomezuWorktreeNudge", &e.worktreeNudge},
		{"matomezuWorkroomGoOnNudge", &e.goOnNudge},
		{"matomezuWorkroomShowRefusal", &e.showRefusal},
		{"matomezuCatalogRows", &e.catalogRows},
		{"matomezuCatalogRuns", &e.catalogRuns},
		{"matomezuWaitNudges", &e.waitNudges},
		{"matomezuWorkroomWorkKey", &e.workKey},
		{"matomezuUnexpired", &e.live},
		{"matomezuSentToRooms", &e.sentTo},
	} {
		if err := vm.ExportTo(vm.Get(f.name), f.to); err != nil {
			return nil, fmt.Errorf("engine.js has no %s: %w", f.name, err)
		}
	}
	use, ok := goja.AssertFunction(vm.Get("matomezuUse"))
	if !ok {
		return nil, fmt.Errorf("engine.js has no matomezuUse")
	}
	e.use = use
	disabledFor, ok := goja.AssertFunction(vm.Get("matomezuDisabledPlugins"))
	if !ok {
		return nil, fmt.Errorf("engine.js has no matomezuDisabledPlugins")
	}
	e.disabledFor = disabledFor
	if err := vm.ExportTo(vm.Get("matomezuEnabledPlugins"), &e.enabled); err != nil || e.enabled == nil {
		return nil, fmt.Errorf("engine.js has no matomezuEnabledPlugins: %v", err)
	}
	var builtin func() string
	if err := vm.ExportTo(vm.Get("matomezuBuiltinPlugins"), &builtin); err != nil || builtin == nil {
		return nil, fmt.Errorf("engine.js has no matomezuBuiltinPlugins: %v", err)
	}
	if err := json.Unmarshal([]byte(builtin()), &e.builtin); err != nil {
		return nil, err
	}
	var names func() string
	if err := vm.ExportTo(vm.Get("matomezuModuleNames"), &names); err != nil {
		return nil, fmt.Errorf("engine.js has no matomezuModuleNames: %w", err)
	}
	if err := json.Unmarshal([]byte(names()), &e.modules); err != nil {
		return nil, err
	}
	// 共有の AI の一覧は、UseFor が e.aiCatalog を入れ替えるだけで、中身をその場で書き換えないので、どの Engine も同じ物を指してよい
	e.aiCatalog = builtinAICatalog(e.readAI)
	return e, nil
}

// lockUntimed は、lock と同じく鍵を取るが、打ち切らない。追加プラグインの関数を呼ばず、失敗すると常駐が立たない口（定義の宣言を読むだけの
// Kinds・SubjectRoles）だけが使う
func (e *Engine) lockUntimed(err *error) func() {
	e.mu.Lock()
	return func() {
		if r := recover(); r != nil {
			*err = fmt.Errorf("engine: %v", r)
		}
		e.mu.Unlock()
	}
}

// ReadTimeoutSec は、エンジンの 1 回の計算を待つ秒数（アクションを行う PerformWith は、頼みの秒数で待つ）。待つ間は Engine（と、その上の Hub）の鍵を持ったままなので、
// 終わらない計算に全員が巻き込まれないよう打ち切る
const ReadTimeoutSec = 30

// ErrTimedOut は、計算が決まった時間で終わらず打ち切った事を表す
var ErrTimedOut = errors.New("the calculation did not end in time")

// TimedOutError は、打ち切った計算（errors.Is で ErrTimedOut）。Plugin は、打ち切ったときに動いていたコードの追加プラグイン
// （追加プラグインのコードが動いていなければ空）
type TimedOutError struct {
	Plugin string
	err    error
}

func (t *TimedOutError) Error() string { return t.err.Error() }
func (t *TimedOutError) Unwrap() error { return t.err }

// lock は、エンジンをほかの呼び出しと重ならないように取り、返す関数で放す。放す前に、engine.js が投げた物（panic）を受け止めて err にする。
// 計算が走った時間が e.limit を超えたら打ち切って、err を TimedOutError にする。
// 使い方: 名前付きの戻り値 err を持つ関数の頭で defer e.lock(&err)()（返す関数を defer に直に渡すので、その中の recover が効く）。
// 数え始めは鍵を取ったあと（ほかの呼び出しを待った時間は数えない）。goja の組み込みの 1 つの処理（長い正規表現など）の途中では打ち切れない
func (e *Engine) lock(err *error) func() {
	if e.vm == nil { // 動かす物の無いエンジン（計算は、どれも lock が error にする）
		return e.lockUntimed(err)
	}
	e.mu.Lock()
	stop := interruptAfterRun(e.vm, e.limit)
	return func() {
		r := recover()
		stop()
		e.vm.ClearInterrupt()
		if r != nil {
			*err = fmt.Errorf("engine: %v", r)
			if thrown, ok := r.(error); ok && interrupted(thrown) != nil {
				*err = thrown
			}
		}
		// 打ち切りは、投げられて届く口と、error で返る口（goja.Callable・RunScript）がある
		if stopped := interrupted(*err); stopped != nil {
			*err = &TimedOutError{Plugin: e.runningPlugin(stopped), err: fmt.Errorf("engine: %w (stopped after %v): %v", ErrTimedOut, e.limit, *err)}
		}
		e.mu.Unlock()
	}
}

// interrupted は、err が打ち切りなら、その goja の error（違えば nil）
func interrupted(err error) *goja.InterruptedError {
	var stopped *goja.InterruptedError
	if errors.As(err, &stopped) {
		return stopped
	}
	return nil
}

// runningPlugin は、打ち切ったときに動いていたコードの追加プラグイン（呼び出しの内側から見て、最初に見つかる物。無ければ空。e.mu を持って呼ぶ）
func (e *Engine) runningPlugin(stopped *goja.InterruptedError) string {
	for _, f := range stopped.Stack() {
		if id := e.addedCode[f.SrcName()]; id != "" {
			return id
		}
	}
	return ""
}

// Assemblies は、機能台帳を組み直した回数。h.mu を持たずに何回かに分けて確かめる物（プロジェクトのインポート）が、間に機能台帳が変わったかを見るのに使う
func (e *Engine) Assemblies() int64 { return e.assemblies.Load() }

// Builtin は、ビルトインプラグインか
func (e *Engine) Builtin(id string) bool {
	return slices.Contains(e.builtin, id)
}

// Modules は、追加プラグインが借りる名前（変換で取り込まない名前）
func (e *Engine) Modules() plugin.Modules {
	return e.modules
}

// UseFor は追加プラグインを動かして受け取り、ビルトインプラグインに足して組み直す。返すのはプラグインの id（bundles の順）。
// settings（利用者の設定の JSON）を渡すと、利用者が有効にしていない追加プラグインと alsoOff の物（依存先が足りない物）は、コードを動かさず id だけで組む（無効のプラグイン。Disabled が id を返す）。nil なら全部有効。
// closures（追加プラグインの id から依存先の id。plugin.Closures）を渡すと、そのうち有効で組む物を、ビルトインプラグインと依存先だけで組めるかを先に確かめ、組めなければ *UndeclaredError（E326。依存先に書いていない追加プラグインを名指している）。
// 無効で組む物は名乗りだけなので確かめない。確かめが通った物は覚えておき、同じコードの組なら次から確かめない。
// 動かせない・default でプラグインを出していない・manifest と id が違う・台帳アセンブルで食い違うなら error で、前の組のまま
func (e *Engine) UseFor(bundles []*plugin.Bundle, settings json.RawMessage, alsoOff []string, closures map[string][]string) (ids []string, err error) {
	defer e.lock(&err)()
	// 今の組がビルトインプラグインだけなら、足す物の無い組み直しは同じ組になる（設定が効くのは追加プラグインの有効・無効だけ）
	if len(bundles) == 0 && !e.withAdded {
		return nil, nil
	}
	off, err := e.offFor(bundles, settings, alsoOff)
	if err != nil {
		return nil, err
	}
	toCheck := e.closuresToCheck(bundles, off, closures)
	plugins := make([]any, 0, len(bundles))
	for _, b := range bundles {
		// 無効の物は、入口のコードを動かさない（ビルトインと同じ VM なので、動かせば無効の間も共通の物を書き換えられる）。名乗りは manifest から画面と常駐が出す
		if slices.Contains(off, b.Manifest.ID) {
			stand := e.vm.NewObject()
			if err := stand.Set("id", b.Manifest.ID); err != nil {
				return nil, err
			}
			plugins = append(plugins, stand)
			ids = append(ids, b.Manifest.ID)
			continue
		}
		// CommonJS の JS を module の中で動かし、default で出したものを受け取る
		e.ranAdded = true
		if e.addedCode == nil {
			e.addedCode = map[string]string{}
		}
		e.addedCode[b.Dir] = b.Manifest.ID
		v, err := e.vm.RunScript(b.Dir, "(function(){var module={exports:{}};var exports=module.exports;\n"+b.Engine+"\n;return module.exports.default})()")
		if err != nil {
			return nil, fmt.Errorf("plugin %s: %w", b.Dir, err)
		}
		obj, ok := v.(*goja.Object)
		id := ""
		if ok {
			if got := obj.Get("id"); got != nil {
				id = got.String()
			}
		}
		if !ok || id == "" {
			return nil, fmt.Errorf("plugin %s: %s must export the plugin as default (export default definePlugin(...))", b.Dir, b.Manifest.Engine)
		}
		if id != b.Manifest.ID {
			return nil, fmt.Errorf("plugin %s: the id in %s is %q, but %s exports %q", b.Dir, plugin.ManifestFile, b.Manifest.ID, b.Manifest.Engine, id)
		}
		plugins = append(plugins, v)
		ids = append(ids, id)
	}
	// JS の側が、新しい組で MCP 公開ツールの actions が返す物まで作り終えてから入れ替える（途中で失敗すれば前の組のまま）
	args := []goja.Value{e.vm.NewArray(plugins...)}
	if settings != nil {
		off, err := json.Marshal(append([]string{}, alsoOff...))
		if err != nil {
			return nil, err
		}
		args = append(args, e.vm.ToValue(string(settings)), e.vm.ToValue(string(off)))
	} else {
		args = append(args, goja.Undefined(), goja.Undefined())
	}
	if closures != nil {
		c, err := json.Marshal(toCheck)
		if err != nil {
			return nil, err
		}
		args = append(args, e.vm.ToValue(string(c)))
	}
	e.assemblies.Add(1)
	res, err := e.use(goja.Undefined(), args...)
	if err != nil {
		err = fmt.Errorf("plugins: %w", err)
		if id := undeclaredPlugin(err); id != "" {
			return nil, &UndeclaredError{Plugin: id, err: err}
		}
		if interrupted(err) == nil {
			e.noteChecked(bundles, toCheck) // E326 でも打ち切りでもなければ、確かめはどれも通っている
		}
		return nil, err
	}
	e.noteChecked(bundles, toCheck)
	var used struct {
		Warnings []Warning       `json:"warnings"`
		AI       json.RawMessage `json:"ai"`
		Disabled []string        `json:"disabled"`
		Warned   []string        `json:"warned"`
	}
	if err := json.Unmarshal([]byte(res.String()), &used); err != nil {
		return nil, fmt.Errorf("plugins: %w", err)
	}
	e.warnings = used.Warnings
	e.aiCatalog = used.AI
	e.disabled = used.Disabled
	e.warned = used.Warned
	e.withAdded = len(bundles) > 0
	return ids, nil
}

// offFor は、settings のとき無効で組む追加プラグインの id（利用者が有効にしていない物と alsoOff。settings が nil なら無し）。e.mu を持って呼ぶ
func (e *Engine) offFor(bundles []*plugin.Bundle, settings json.RawMessage, alsoOff []string) ([]string, error) {
	if settings == nil {
		return nil, nil
	}
	all := make([]string, len(bundles))
	for i, b := range bundles {
		all[i] = b.Manifest.ID
	}
	of, err := json.Marshal(all)
	if err != nil {
		return nil, err
	}
	res, err := e.disabledFor(goja.Undefined(), e.vm.ToValue(string(settings)), e.vm.ToValue(string(of)))
	if err != nil {
		return nil, err
	}
	var off []string
	if err := json.Unmarshal([]byte(res.String()), &off); err != nil {
		return nil, err
	}
	return append(off, alsoOff...), nil
}

// Warned は、今の組で定義の warning のあるプラグインの id
func (e *Engine) Warned() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.warned)
}

// Disabled は、最後に組み直したときに無効で組んだ追加プラグインの id
func (e *Engine) Disabled() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return slices.Clone(e.disabled)
}

// Enabled は、有効のプラグインの id（ビルトインプラグインと、無効で組んでいない追加プラグイン。今の組の物）
func (e *Engine) Enabled() []string {
	e.mu.Lock()
	defer e.mu.Unlock()
	var ids []string
	if err := json.Unmarshal([]byte(e.enabled()), &ids); err != nil {
		return nil
	}
	return ids
}

// DisabledFor は、設定 settings（JSON）のとき、追加プラグイン of（nil なら今足している物）のうち利用者が無効にした物の id
func (e *Engine) DisabledFor(settings json.RawMessage, of []string) (ids []string, err error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	args := []goja.Value{e.vm.ToValue(string(settings))}
	if of != nil {
		b, err := json.Marshal(of)
		if err != nil {
			return nil, err
		}
		args = append(args, e.vm.ToValue(string(b)))
	}
	res, err := e.disabledFor(goja.Undefined(), args...)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(res.String()), &ids); err != nil {
		return nil, err
	}
	return ids, nil
}

// SettingsWithPluginsOff は、利用者の設定 settings で追加プラグイン ids を無効に戻した設定（uninstalled なら、UI マッピングの差分からも ids の物を消す。
// 変わらなければ nil。書くのは常駐）
func (e *Engine) SettingsWithPluginsOff(settings json.RawMessage, ids []string, uninstalled bool) (out json.RawMessage, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("{}")
	}
	b, err := json.Marshal(ids)
	if err != nil {
		return nil, err
	}
	defer e.lock(&err)()
	res := e.pluginsOff(string(settings), string(b), uninstalled)
	if res == "null" {
		return nil, nil
	}
	return json.RawMessage(res), nil
}

// SettingsWithMappingChangesCleared は、利用者の設定 settings から UI マッピングの差分を消した設定（もう無ければ nil。書くのは常駐）
func (e *Engine) SettingsWithMappingChangesCleared(settings json.RawMessage) (out json.RawMessage, err error) {
	if len(settings) == 0 {
		settings = json.RawMessage("{}")
	}
	defer e.lock(&err)()
	res := e.mappingCleared(string(settings))
	if res == "null" {
		return nil, nil
	}
	return json.RawMessage(res), nil
}

// Warnings は、最後に組み直したときの warning（止めるほどではない間違い。1 行ずつ）
func (e *Engine) Warnings() []Warning {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.warnings
}

// randomUUID は版 4 の UUID（画面の crypto.randomUUID と同じ形）
func randomUUID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// UndeclaredError は、UseFor で、追加プラグイン Plugin がビルトインプラグインと依存先だけでは組めなかった（E326。依存先に書いていない追加プラグインの定義を名指している）。
// 文は、ほかの組めない訳と同じく、engine.js が投げた物のまま
type UndeclaredError struct {
	Plugin string
	err    error
}

func (u *UndeclaredError) Error() string { return u.err.Error() }
func (u *UndeclaredError) Unwrap() error { return u.err }

// undeclaredPlugin は、engine.js が投げた物が E326 なら、その追加プラグインの id（違えば空）
func undeclaredPlugin(err error) string {
	var ex *goja.Exception
	if !errors.As(err, &ex) {
		return ""
	}
	obj, ok := ex.Value().(*goja.Object)
	if !ok || obj.Get("code") == nil || obj.Get("code").String() != "E326" {
		return ""
	}
	params, ok := obj.Get("params").(*goja.Object)
	if !ok || params.Get("plugin") == nil {
		return ""
	}
	return params.Get("plugin").String()
}

// closuresToCheck は、closures のうち、確かめる物（有効で組む物で、同じコードの組で確かめが通っていない物）。closures が nil なら nil。e.mu を持って呼ぶ
func (e *Engine) closuresToCheck(bundles []*plugin.Bundle, off []string, closures map[string][]string) map[string][]string {
	if closures == nil {
		return nil
	}
	toCheck := map[string][]string{}
	for id, deps := range closures {
		if slices.Contains(off, id) || e.checkedClosures[closureKey(bundles, id, deps)] {
			continue
		}
		toCheck[id] = deps
	}
	return toCheck
}

// noteChecked は、checked の物を、確かめが通った物として覚える（e.mu を持って呼ぶ）
func (e *Engine) noteChecked(bundles []*plugin.Bundle, checked map[string][]string) {
	for id, deps := range checked {
		if e.checkedClosures == nil {
			e.checkedClosures = map[string]bool{}
		}
		e.checkedClosures[closureKey(bundles, id, deps)] = true
	}
}

// closureKey は、追加プラグイン id を依存先 deps だけで組む確かめの鍵（id と依存先の並びと、それぞれの入口のコードのハッシュ）
func closureKey(bundles []*plugin.Bundle, id string, deps []string) string {
	h := sha256.New()
	for _, x := range append([]string{id}, deps...) {
		h.Write([]byte(x))
		h.Write([]byte{0})
		code := ""
		if i := slices.IndexFunc(bundles, func(b *plugin.Bundle) bool { return b.Manifest.ID == x }); i >= 0 {
			code = bundles[i].Engine
		}
		sum := sha256.Sum256([]byte(code))
		h.Write(sum[:])
	}
	return hex.EncodeToString(h.Sum(nil))
}

// SetLimitForTest は、1 回の計算を待つ時間を limit にする（終わらない計算を、短い時間で試す）
func (e *Engine) SetLimitForTest(limit time.Duration) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.limit = limit
}

// RanAddedForTest は、追加プラグインの入口のコードを一度でも動かしたか（テストがエンジンを使い回してよいかを見分ける）
func (e *Engine) RanAddedForTest() bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.ranAdded
}
