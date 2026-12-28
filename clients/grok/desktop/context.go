package desktop

// AI のコンテキストの大きさ: Grok のデスクトップ版が会話ごとに持つ SQLite の記録から、今のコンテキストの量と上限を読む。
// フックの入力にある量（stop の input_tokens など）はターンの合計で、今の量ではない。
// 記録の形はアプリが公式に約束した物ではないので、頼る所はこのファイルに閉じ、知らない形なら読めないとする。
// 形の出どころは、アプリ 3.36.4 の extensions/cursor-agent-host の daemon.cjs（readManifest・decodeRoot・ConversationTokenDetails）

import (
	"context"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/umaxyon/matomezu/clients/agenthook"
	"github.com/umaxyon/matomezu/internal/aiwire"
	_ "modernc.org/sqlite" // C を使わない SQLite
)

const (
	// contextReadMost は、記録を読むのにかけてよい時間（アプリが書いていて読めなければ諦め、フックを待たせない）
	contextReadMost = time.Second
	// rootManifestKey は、今の会話の根の id を書いた値の鍵（ItemTable）
	rootManifestKey = "agentHost:sessionManifest"
	// rootManifestVersion は、読み方を確かめた形の版（ほかの版は、根の中の並びが違う）
	rootManifestVersion = 2
	// rootKeyPrefix は、根の中身の鍵の頭（cursorDiskKV。続きは根の id）
	rootKeyPrefix = "agentKv:blob:"
)

// 根の protobuf の項目の番号
const (
	fieldTokenDetails = 5 // 会話の量（ConversationTokenDetails）
	fieldUsedTokens   = 1 // その中の、今の量
	fieldMaxTokens    = 2 // その中の、上限
)

// ReadContextUse は、利用者のホームのフォルダ home の下の、会話 session の記録から、今のコンテキストの量と上限を読む（読めなければ NoContextUse）。
// 読むだけで開き、アプリの書き込みを止めない。最新の値はまだ WAL にだけあることが多いので、WAL も読む開き方にする
func ReadContextUse(home, session string) aiwire.ContextUse {
	if home == "" || session == "" || strings.ContainsAny(session, `/\:`) || strings.Trim(session, ".") == "" {
		return agenthook.NoContextUse
	}
	path := filepath.Join(appDir(home), "sessions", session, "session.sqlite")
	if info, err := os.Stat(path); err != nil || !info.Mode().IsRegular() {
		return agenthook.NoContextUse
	}
	root, ok := readRoot(path)
	if !ok {
		return agenthook.NoContextUse
	}
	return agenthook.WithScale(tokenDetails(root))
}

// readRoot は、記録 path の今の会話の根の中身を読む（id と中身は、同じ時点の物を 1 つの読み取りで読む）
func readRoot(path string) ([]byte, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), contextReadMost)
	defer cancel()
	db, err := sql.Open("sqlite", readOnlyURI(path))
	if err != nil {
		return nil, false
	}
	defer db.Close()
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, false
	}
	defer func() { _ = tx.Rollback() }()
	var text []byte
	if tx.QueryRowContext(ctx, "SELECT value FROM ItemTable WHERE key = ?", rootManifestKey).Scan(&text) != nil {
		return nil, false
	}
	var manifest struct {
		Version int    `json:"manifestVersion"`
		Root    string `json:"latestRootBlobIdHex"`
	}
	if json.Unmarshal(text, &manifest) != nil || manifest.Version != rootManifestVersion || manifest.Root == "" {
		return nil, false
	}
	var root []byte
	if tx.QueryRowContext(ctx, "SELECT value FROM cursorDiskKV WHERE key = ?", rootKeyPrefix+manifest.Root).Scan(&root) != nil {
		return nil, false
	}
	return root, true
}

// readOnlyURI は、SQLite のファイル path を読むだけで開く URI（Windows のドライブのパスは /C:/… の形にする）
func readOnlyURI(path string) string {
	slashed := filepath.ToSlash(path)
	if !strings.HasPrefix(slashed, "/") {
		slashed = "/" + slashed
	}
	uri := url.URL{Scheme: "file", Path: slashed, RawQuery: "mode=ro&_pragma=busy_timeout(200)"}
	return uri.String()
}

// tokenDetails は、根の中身 root から量と上限を取り出す（形が違えばどちらも 0）。root は、4 バイト（リトルエンディアン）の長さ・その長さの JSON・protobuf の順
func tokenDetails(root []byte) (used, limit int64) {
	if len(root) < 4 {
		return 0, 0
	}
	head := uint64(binary.LittleEndian.Uint32(root))
	if head > uint64(len(root)-4) || !json.Valid(root[4:4+head]) {
		return 0, 0
	}
	var details []byte
	if !eachField(root[4+head:], func(number, _ uint64, data []byte) {
		if number == fieldTokenDetails {
			details = data
		}
	}) {
		return 0, 0
	}
	if !eachField(details, func(number, value uint64, data []byte) {
		switch {
		case data != nil:
		case number == fieldUsedTokens:
			used = int64(value)
		case number == fieldMaxTokens:
			limit = int64(value)
		}
	}) {
		return 0, 0
	}
	return used, limit
}

// eachField は、protobuf の並び b の項目を 1 つずつ渡す（数なら value、長さの付いた物なら nil でない data）。最後まで読めたかを返す
func eachField(b []byte, field func(number, value uint64, data []byte)) bool {
	for len(b) > 0 {
		tag, n := binary.Uvarint(b)
		if n <= 0 || tag>>3 == 0 {
			return false
		}
		b = b[n:]
		switch tag & 7 {
		case 0:
			value, n := binary.Uvarint(b)
			if n <= 0 {
				return false
			}
			field(tag>>3, value, nil)
			b = b[n:]
		case 1, 5:
			size := 8
			if tag&7 == 5 {
				size = 4
			}
			if len(b) < size {
				return false
			}
			b = b[size:]
		case 2:
			size, n := binary.Uvarint(b)
			if n <= 0 || size > uint64(len(b)-n) {
				return false
			}
			end := n + int(size)
			field(tag>>3, 0, b[n:end:end])
			b = b[end:]
		default:
			return false
		}
	}
	return true
}
