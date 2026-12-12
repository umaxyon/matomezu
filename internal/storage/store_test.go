package storage

import (
	"database/sql"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"sync"
	"sync/atomic"
	"testing"
)

// テストの置き場: MATOMEZU_TEST_STORE=postgres なら、open は一時の PostgreSQL のクラスタの database を開く（無ければ落ちる）。
// ほかは SQLite のファイル。SQLite の中を直に見るテストは sqliteOnly を、PostgreSQL だけのテストは pgURL を呼ぶ

const testHost = "test-host"

func onPostgres() bool { return os.Getenv("MATOMEZU_TEST_STORE") == "postgres" }

// sqliteOnly は、SQLite の中を直に見るテストを、PostgreSQL で流すときに飛ばす
func sqliteOnly(t *testing.T) {
	t.Helper()
	if onPostgres() {
		t.Skip("reads SQLite itself")
	}
}

func TestMain(m *testing.M) {
	code := m.Run()
	stopTestPG()
	os.Exit(code)
}

var testPG struct {
	once  sync.Once
	dir   string
	bin   string
	admin string // クラスタの postgres の database の接続文字列
	err   error
	n     atomic.Int64
	paths sync.Map // テストの置き場のパス → その database の接続文字列（同じパスを開き直すと同じ database）
}

// pgBin は、PostgreSQL のサーバーの命令（initdb・pg_ctl）の置き場
func pgBin() (string, error) {
	if dir := os.Getenv("MATOMEZU_TEST_PG_BIN"); dir != "" {
		return dir, nil
	}
	if p, err := exec.LookPath("pg_ctl"); err == nil {
		return filepath.Dir(p), nil
	}
	var found []string
	for _, pattern := range []string{"/usr/lib/postgresql/*/bin/pg_ctl", "/opt/homebrew/opt/postgresql@*/bin/pg_ctl", "/usr/local/opt/postgresql@*/bin/pg_ctl"} {
		m, _ := filepath.Glob(pattern)
		found = append(found, m...)
	}
	if len(found) == 0 {
		return "", fmt.Errorf("no PostgreSQL server (pg_ctl) found: install it, or set MATOMEZU_TEST_PG_BIN")
	}
	sort.Strings(found)
	return filepath.Dir(found[len(found)-1]), nil
}

// startTestPG は、一時のクラスタを立てる（ソケットだけで待ち、メモリを小さく）
func startTestPG() {
	bin, err := pgBin()
	if err != nil {
		testPG.err = err
		return
	}
	dir, err := os.MkdirTemp("", "mzpg")
	if err != nil {
		testPG.err = err
		return
	}
	testPG.dir, testPG.bin = dir, bin
	data := filepath.Join(dir, "data")
	if out, err := exec.Command(filepath.Join(bin, "initdb"), "-D", data, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-sync", "--no-instructions").CombinedOutput(); err != nil {
		testPG.err = fmt.Errorf("initdb: %v: %s", err, out)
		return
	}
	opts := fmt.Sprintf("-k %s -c listen_addresses= -c shared_buffers=32MB -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=200", dir)
	if out, err := exec.Command(filepath.Join(bin, "pg_ctl"), "-D", data, "-l", filepath.Join(dir, "log"), "-o", opts, "-w", "start").CombinedOutput(); err != nil {
		testPG.err = fmt.Errorf("pg_ctl start: %v: %s", err, out)
		return
	}
	testPG.admin = fmt.Sprintf("postgres://postgres@/postgres?host=%s", dir)
}

func stopTestPG() {
	if testPG.dir == "" {
		return
	}
	exec.Command(filepath.Join(testPG.bin, "pg_ctl"), "-D", filepath.Join(testPG.dir, "data"), "-m", "immediate", "-w", "stop").Run()
	os.RemoveAll(testPG.dir)
}

// pgURL は、空の database を作り、その接続文字列を返す（テストの終わりに消す）。PostgreSQL で流していなければ飛ばす
func pgURL(t *testing.T) string {
	t.Helper()
	if !onPostgres() {
		t.Skip("PostgreSQL only: set MATOMEZU_TEST_STORE=postgres")
	}
	testPG.once.Do(startTestPG)
	if testPG.err != nil {
		t.Fatal(testPG.err)
	}
	name := fmt.Sprintf("t%d", testPG.n.Add(1))
	admin, err := sql.Open("pgx", testPG.admin)
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	if _, err := admin.Exec(`CREATE DATABASE ` + name); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		a, err := sql.Open("pgx", testPG.admin)
		if err != nil {
			return
		}
		defer a.Close()
		a.Exec(`DROP DATABASE ` + name + ` WITH (FORCE)`)
	})
	return fmt.Sprintf("postgres://postgres@/%s?host=%s", name, testPG.dir)
}

// openPGForTest は、database url を、テストのホストの置き場として開く（探す文字の索引はテストの一時のフォルダ）
func openPGForTest(t *testing.T, url string) (Storage, error) {
	t.Helper()
	return OpenPostgres(url, PostgresOptions{Host: testHost, SearchPath: filepath.Join(t.TempDir(), "search.db")})
}

// open は、テストの置き場を開く（無ければ作る）。PostgreSQL で流すときは、path ごとに 1 つの database
func open(t *testing.T, path string) Storage {
	t.Helper()
	var s Storage
	var err error
	if onPostgres() {
		url, known := testPG.paths.Load(path)
		if !known {
			u := pgURL(t)
			if err := InitPostgres(u); err != nil {
				t.Fatal(err)
			}
			testPG.paths.Store(path, u)
			url = u
		}
		s, err = openPGForTest(t, url.(string))
	} else {
		s, err = OpenSQLite(path)
	}
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}
