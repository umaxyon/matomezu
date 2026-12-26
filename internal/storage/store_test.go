package storage

import (
	"database/sql"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// テストのデータベース: MATOMEZU_TEST_STORE=postgres なら、open は一時の PostgreSQL のクラスタの database を開く
// （PostgreSQL のサーバーの命令 pg_ctl があればそれで、無ければ Docker のコンテナで立てる。どちらも無ければ、Docker を立てる手引きを添えて落ちる）。
// ほかは SQLite のファイル。SQLite の中を直に見るテストは sqliteOnly を、PostgreSQL だけのテストは pgURL を呼ぶ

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
	url   func(database string) string
	box   string // Docker で立てたときのコンテナの名前
	err   error
	n     atomic.Int64
	paths sync.Map // テストのデータベースのパス → その database の接続文字列（同じパスを開き直すと同じ database）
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

// startTestPG は、一時のクラスタを立てる（ソケットだけで待ち、メモリを小さく）。pg_ctl が無ければ Docker で
func startTestPG() {
	bin, err := pgBin()
	if err != nil {
		if _, derr := exec.LookPath("docker"); derr != nil {
			testPG.err = fmt.Errorf("%v (or install Docker)", err)
			return
		}
		startTestPGInDocker()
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
	testPG.url = func(db string) string { return fmt.Sprintf("postgres://postgres@/%s?host=%s", db, dir) }
	testPG.admin = testPG.url("postgres")
}

// testPGLabel は、テストが Docker で立てたコンテナの印（値は立てたテストの pid）
const testPGLabel = "matomezu-test-pg"

// startTestPGInDocker は、一時のクラスタを Docker のコンテナで立てる（データは tmpfs、メモリは 1GB まで、手元の決まっていないポートで待つ）。
// イメージは取りに行かない（テストはループバックの外に出ない。前もって docker pull しておく）。前に落ちたテストが残したコンテナ（立てたテストがもういない物）は先に消す。イメージは MATOMEZU_TEST_PG_IMAGE（無ければ postgres:17）
func startTestPGInDocker() {
	removeLeftTestPG()
	image := os.Getenv("MATOMEZU_TEST_PG_IMAGE")
	if image == "" {
		image = "postgres:17"
	}
	if out, err := exec.Command("docker", "info", "--format", "{{.ServerVersion}}").CombinedOutput(); err != nil {
		testPG.err = fmt.Errorf("Docker is not running: start Docker Desktop (or the Docker service) and run the tests again: %v: %s", err, out)
		return
	}
	name := fmt.Sprintf("%s-%d", testPGLabel, os.Getpid())
	args := []string{"run", "-d", "--rm", "--pull", "never", "--name", name, "--label", fmt.Sprintf("%s=%d", testPGLabel, os.Getpid()),
		"--memory", "1g", "--tmpfs", "/var/lib/postgresql/data", "-p", "127.0.0.1::5432",
		"-e", "POSTGRES_HOST_AUTH_METHOD=trust", image,
		"-c", "shared_buffers=32MB", "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off", "-c", "max_connections=200"}
	if out, err := exec.Command("docker", args...).CombinedOutput(); err != nil {
		testPG.err = fmt.Errorf("docker run %s (the tests do not pull it: docker pull %s first): %v: %s", image, image, err, out)
		return
	}
	testPG.box = name
	out, err := exec.Command("docker", "port", name, "5432/tcp").Output()
	if err != nil {
		testPG.err = fmt.Errorf("docker port: %v", err)
		return
	}
	addr := strings.TrimSpace(strings.SplitN(string(out), "\n", 2)[0])
	testPG.url = func(db string) string { return fmt.Sprintf("postgres://postgres@%s/%s?sslmode=disable", addr, db) }
	testPG.admin = testPG.url("postgres")
	// 立ち上がりの途中で一度止まって立ち直るので、問い合わせが通るまで待つ
	deadline := time.Now().Add(60 * time.Second)
	for {
		db, err := sql.Open("pgx", testPG.admin)
		if err == nil {
			err = db.Ping()
			if err == nil {
				_, err = db.Exec(`SELECT 1`)
			}
			db.Close()
		}
		if err == nil {
			return
		}
		if time.Now().After(deadline) {
			testPG.err = fmt.Errorf("the PostgreSQL in Docker did not start: %v", err)
			return
		}
		time.Sleep(300 * time.Millisecond)
	}
}

// removeLeftTestPG は、立てたテストがもういないコンテナを消す
func removeLeftTestPG() {
	out, err := exec.Command("docker", "ps", "-a", "--filter", "label="+testPGLabel, "--format", `{{.Names}} {{.Label "`+testPGLabel+`"}}`).Output()
	if err != nil {
		return
	}
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		name, pid, ok := strings.Cut(line, " ")
		if !ok {
			continue
		}
		if n, err := strconv.Atoi(pid); err == nil && processAlive(n) {
			continue
		}
		exec.Command("docker", "rm", "-f", name).Run()
	}
}

func stopTestPG() {
	if testPG.box != "" {
		exec.Command("docker", "rm", "-f", testPG.box).Run()
		return
	}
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
	return testPG.url(name)
}

// openPGForTest は、database url を、テストのホストのデータベースとして開く（探す文字の索引はテストの一時のフォルダ）
func openPGForTest(t *testing.T, url string) (Storage, error) {
	t.Helper()
	return OpenPostgres(url, PostgresOptions{SearchPath: filepath.Join(t.TempDir(), "search.db"), TempDir: t.TempDir()})
}

// open は、テストのデータベースを開く（無ければ作る）。PostgreSQL で流すときは、path ごとに 1 つの database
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
