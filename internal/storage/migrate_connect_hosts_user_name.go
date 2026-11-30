package storage

import (
	"database/sql"
	"encoding/json"
	"strings"
)

const (
	connectHostsSetting = "@matomezu/network:connect-hosts"
	userNameSetting     = "@matomezu/base:user-name"
)

// offConnectHostsWithoutUserName は、ほかのホストとつなぐが入なのに利用者名が空（空白だけも）の利用者の設定から、つなぐの値を外して切（既定）にする。
// ほかのホストは利用者名でこのホストを見分けるので、利用者の設定を変えるアクションはこの組を書かない。ほかのキーと書いた時刻は変えない
func offConnectHostsWithoutUserName(tx *sql.Tx) error {
	rows, err := tx.Query(`SELECT user, body FROM settings`)
	if err != nil {
		return err
	}
	changed := map[string]string{}
	for rows.Next() {
		var user, body string
		if err := rows.Scan(&user, &body); err != nil {
			rows.Close()
			return err
		}
		var values map[string]json.RawMessage
		if json.Unmarshal([]byte(body), &values) != nil {
			continue
		}
		var on bool
		var name string
		if json.Unmarshal(values[connectHostsSetting], &on) != nil || !on {
			continue
		}
		_ = json.Unmarshal(values[userNameSetting], &name)
		if strings.TrimSpace(name) != "" {
			continue
		}
		next, ok := withField(json.RawMessage(body), connectHostsSetting, nil)
		if ok {
			changed[user] = string(next)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for user, body := range changed {
		if _, err := tx.Exec(`UPDATE settings SET body = ? WHERE user = ?`, body, user); err != nil {
			return err
		}
	}
	return nil
}
