package main

// 部品を一度入れた・外した・断った AI の記録。ここに名前があるのに部品が入っていなければ、利用者が（AI の側の操作ででも）外したか断ったとみて、matomezu update は入れない

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"slices"

	"github.com/umaxyon/matomezu/internal/home"
)

// pluginRecord は、記録の中身（exists は、記録のファイルがあるか）
type pluginRecord struct {
	exists bool
	// Known は、aiTarget の name の並び。この版の知らない名前も残す
	Known []string `json:"known"`
}

func (r pluginRecord) has(name string) bool { return slices.Contains(r.Known, name) }

func readPluginRecord() (pluginRecord, error) {
	h, err := openHome()
	if err != nil {
		return pluginRecord{}, err
	}
	return pluginRecordOf(h)
}

func pluginRecordOf(h *home.Home) (pluginRecord, error) {
	b, err := h.ReadClientPlugins()
	if errors.Is(err, fs.ErrNotExist) {
		return pluginRecord{}, nil
	}
	r := pluginRecord{exists: true}
	if err == nil {
		err = json.Unmarshal(b, &r)
	}
	if err != nil {
		err = fmt.Errorf("the list of the AI programs matomezu was added to or removed from could not be read: %w. Delete %s, then run `matomezu plugin install`", err, h.ClientPluginsPath())
	}
	return r, err
}

// recordPlugins は、名前 names を記録に足す（プラグインの鍵 withPluginLock を取ってから呼ぶ）
func recordPlugins(names ...string) error {
	h, err := openHome()
	if err != nil {
		return err
	}
	r, err := pluginRecordOf(h)
	if err != nil {
		return err
	}
	had := len(r.Known)
	for _, n := range names {
		if !r.has(n) {
			r.Known = append(r.Known, n)
		}
	}
	if r.exists && len(r.Known) == had {
		return nil
	}
	b, err := json.Marshal(r)
	if err != nil {
		return err
	}
	return h.WriteClientPlugins(b)
}
