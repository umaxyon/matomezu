package storage

import (
	"database/sql"
	"strconv"
	"strings"
	"sync/atomic"
)

// conn は、データベースへのつなぎ。SQL は SQLite の書き方（置き場所は ?）で書き、PostgreSQL のときは $1, $2… に直して渡す
type conn struct {
	*sql.DB
	pg     bool
	writes atomic.Int64 // 書けた回数（PostgreSQL の Changes。SQLite は total_changes で数える）
	// afterWrite は、書けたあとに呼ぶ物（PostgreSQL のデータベースが、バックアップのあとに書かれた印を残す。無ければ nil）
	afterWrite func()
}

// wrote は、書けたことを数える
func (c *conn) wrote() {
	c.writes.Add(1)
	if c.afterWrite != nil {
		c.afterWrite()
	}
}

func (c *conn) bind(q string) string {
	if !c.pg {
		return q
	}
	return rebind(q)
}

func (c *conn) Exec(q string, args ...any) (sql.Result, error) {
	r, err := c.DB.Exec(c.bind(q), args...)
	if err == nil {
		c.wrote()
	}
	return r, err
}
func (c *conn) Query(q string, args ...any) (*sql.Rows, error) { return c.DB.Query(c.bind(q), args...) }
func (c *conn) QueryRow(q string, args ...any) *sql.Row        { return c.DB.QueryRow(c.bind(q), args...) }
func (c *conn) Prepare(q string) (*sql.Stmt, error)            { return c.DB.Prepare(c.bind(q)) }

func (c *conn) Begin() (*txn, error) {
	tx, err := c.DB.Begin()
	if err != nil {
		return nil, err
	}
	return &txn{Tx: tx, pg: c.pg, parent: c}, nil
}

// txn は、conn の上の 1 回の書き込み（SQL の直し方は conn と同じ）
type txn struct {
	*sql.Tx
	pg     bool
	parent *conn // 書けた回数を数える先（移し替えの中で包んだ物は nil）
}

func (t *txn) Commit() error {
	err := t.Tx.Commit()
	if err == nil && t.parent != nil {
		t.parent.wrote()
	}
	return err
}

func (t *txn) bind(q string) string {
	if !t.pg {
		return q
	}
	return rebind(q)
}

func (t *txn) Exec(q string, args ...any) (sql.Result, error) { return t.Tx.Exec(t.bind(q), args...) }
func (t *txn) Query(q string, args ...any) (*sql.Rows, error) { return t.Tx.Query(t.bind(q), args...) }
func (t *txn) QueryRow(q string, args ...any) *sql.Row        { return t.Tx.QueryRow(t.bind(q), args...) }
func (t *txn) Prepare(q string) (*sql.Stmt, error)            { return t.Tx.Prepare(t.bind(q)) }

// rebind は、SQL の置き場所 ? を、出てきた順に $1, $2… にする（'…' と "…" の中の ? はそのまま）
func rebind(q string) string {
	var b strings.Builder
	n := 0
	var quote byte
	for i := 0; i < len(q); i++ {
		ch := q[i]
		switch {
		case quote != 0:
			if ch == quote {
				quote = 0
			}
		case ch == '\'' || ch == '"':
			quote = ch
		case ch == '?':
			n++
			b.WriteString("$" + strconv.Itoa(n))
			continue
		}
		b.WriteByte(ch)
	}
	return b.String()
}
