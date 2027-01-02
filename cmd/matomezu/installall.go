package main

// 見つけた AI 全部に部品を入れる（名前なしの matomezu plugin install と、matomezu update の残り）。
// 1 つで失敗してもほかを続け、最後に AI ごとの結果を出す。一度入れた・外した・断った AI は記録（pluginrecord.go）に残し、update はそれを勝手に戻さない

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

// aiTarget は、部品を入れる先 1 つ（AI のプログラムか、部品を別に入れるそのデスクトップアプリ）
type aiTarget struct {
	name  string // 記録に書く名前
	title string // 利用者に見せる名前
	typed string // 1 つだけ入れるときに、matomezu plugin install に打つ名前
	later bool   // まだ対応を始めていないか（aiClient の later）
	sight func() (partSight, error)
	// put は、部品を入れるか新しくする。updating は、matomezu update が入っている物を新しくするときか（偽なら、要る設定を全部訊く）
	put func(updating bool) error
}

// partSight は、入れる先を見た様子
type partSight int

const (
	sightNoAI     partSight = iota // AI のプログラムが無い
	sightMissing                   // AI のプログラムは在り、部品は入っていない
	sightIn                        // 部品が入っている
	sightDisabled                  // 部品が入っていて、使わない設定になっている
	sightUnread                    // 入っているかを読めない
)

// installStep は、入れる先 1 つにする事
type installStep int

const (
	stepNothing  installStep = iota
	stepRefresh              // 入っている物を新しくする
	stepAdd                  // 初めて入れる
	stepDisabled             // 使わない設定のまま触らない
	stepUnread               // 読めないので触らず、失敗に数える
	stepLater                // 対応を始めていないので入れない
)

// stepFor は、様子 s の入れる先にする事を決める。recorded は、記録に名前があるか（あるのに入っていなければ、利用者が外したか断った）。updating は matomezu update か
func stepFor(s partSight, recorded, later, updating bool) installStep {
	switch s {
	case sightIn:
		return stepRefresh
	case sightDisabled:
		return stepDisabled
	case sightUnread:
		if later {
			return stepLater
		}
		return stepUnread
	case sightMissing:
		switch {
		case later:
			return stepLater
		case recorded && updating:
			return stepNothing
		}
		return stepAdd
	}
	return stepNothing
}

// notAllowed は、利用者の答えが要る物に、はいの答えが無かった（断られたか、訊けなかった）ので入れなかったこと
type notAllowed struct{ error }

func (e notAllowed) Unwrap() error { return e.error }

// wasNotAllowed は、err が、はいの答えが無かったことか
func wasNotAllowed(err error) bool {
	var e notAllowed
	return errors.As(err, &e)
}

// allInstaller は、見つけた AI 全部に入れるのに使う、OS への口（テストで差し替える）
type allInstaller struct {
	out      io.Writer
	updating bool
	canAsk   func() bool // 端末の利用者に訊けるか
	targets  []aiTarget
	locked   func(func() error) error // プラグインの登録・更新の鍵を取って行う
	recorded func() (pluginRecord, error)
	record   func(names ...string) error
}

// installAll は、見つけた AI 全部に部品を入れる（updating なら、入っている物を新しくし、初めて見つけた AI に足す）
func installAll(updating bool) error {
	return allInstaller{
		out: os.Stdout, updating: updating, canAsk: byUser, targets: aiTargets(),
		locked: withPluginLock, recorded: readPluginRecord, record: recordPlugins,
	}.run()
}

func (a allInstaller) run() error {
	record, err := a.recorded()
	if err != nil {
		if !a.updating {
			return err
		}
	}
	// 記録を読めない更新では、外した AI に入れてしまわないよう、入っている物だけを新しくし、記録も書かない
	unknown := err != nil
	var failures []error
	if unknown {
		failures = append(failures, err)
		a.record = func(...string) error { return nil }
	}

	type planned struct {
		aiTarget
		step installStep
		err  error
	}
	var plan []planned
	var found, added, later []string
	for _, t := range a.targets {
		s, err := t.sight()
		step := stepFor(s, unknown || record.has(t.name), t.later, a.updating)
		switch step {
		case stepNothing:
			if s != sightNoAI {
				found = append(found, t.title)
			}
			continue
		case stepLater:
			later = append(later, t.title)
			continue
		case stepAdd:
			added = append(added, t.title)
		}
		found = append(found, t.title)
		plan = append(plan, planned{aiTarget: t, step: step, err: err})
	}

	if !a.updating {
		if len(found) == 0 {
			a.tellLater(later)
			return fmt.Errorf("no AI program was found on this computer. matomezu works with %s", aiTitles(func(c aiClient) bool { return !c.later }))
		}
		fmt.Fprintf(a.out, "Found: %s\n", strings.Join(found, ", "))
		a.tellLater(later)
	} else if len(added) > 0 {
		fmt.Fprintf(a.out, "New on this computer: %s\n", strings.Join(added, ", "))
		// 記録の無い前の版で外した AI は見分けられず、ここで一度だけ戻る
		if !record.exists {
			fmt.Fprintln(a.out, "matomezu is now added to every AI it finds, also to one you removed it from before. To remove it again: matomezu plugin remove <AI>")
		}
	}

	var rows []installRow
	for _, p := range plan {
		if !a.updating || p.step == stepAdd {
			fmt.Fprintln(a.out)
		}
		row := installRow{title: p.title, state: "installed"}
		switch p.step {
		case stepDisabled:
			row.state, row.next = "disabled", "To use it: matomezu plugin enable "+p.typed
			p.err = a.locked(func() error { return a.record(p.name) })
		case stepUnread:
			p.err = fmt.Errorf("could not tell whether matomezu is in it: %w", p.err)
		default:
			p.err = a.locked(func() error {
				return recordPut(p.name, p.step == stepRefresh, p.put(a.updating && p.step == stepRefresh), a.canAsk, a.record)
			})
		}
		switch {
		case wasNotAllowed(p.err):
			fmt.Fprintf(a.out, "%s: skipped\n", p.title)
			row.state, row.next = "skipped", "To add it: matomezu plugin install "+p.typed
		case p.err != nil:
			fmt.Fprintf(a.out, "%s: failed: %v\n", p.title, p.err)
			row.state, row.next = "failed", "Try again: matomezu plugin install "+p.typed
			failures = append(failures, fmt.Errorf("the plugin for %s: %w", p.title, p.err))
		}
		rows = append(rows, row)
	}
	a.tellRows(rows)
	return errors.Join(failures...)
}

func (a allInstaller) tellLater(titles []string) {
	if len(titles) > 0 && !a.updating {
		fmt.Fprintf(a.out, "Not supported yet: %s\n", strings.Join(titles, ", "))
	}
}

// installRow は、最後に出す、入れる先 1 つの結果（next は利用者が次に打つ物。無ければ空）
type installRow struct{ title, state, next string }

// tellRows は結果を並べる。update では、利用者がする事のある物だけ
func (a allInstaller) tellRows(rows []installRow) {
	wide, installed := 0, false
	var shown []installRow
	for _, r := range rows {
		installed = installed || r.state == "installed"
		if a.updating && r.next == "" {
			continue
		}
		shown = append(shown, r)
		wide = max(wide, len(r.title))
	}
	if len(shown) > 0 {
		fmt.Fprintln(a.out, "\nResult")
		for _, r := range shown {
			fmt.Fprintln(a.out, strings.TrimRight(fmt.Sprintf("  %-*s  %-9s  %s", wide, r.title, r.state, r.next), " "))
		}
	}
	if installed && !a.updating {
		fmt.Fprintln(a.out, "Open a new session in each AI.")
	}
}

// recordPut は、入れる先 name に入れた結果 err を記録に残して返す。残すのは、入っている（had は、入れる前から入っていたか）か、利用者が断ったとき。
// 失敗と、訊けなかった物は残さない（次の update でもう一度試す）
func recordPut(name string, had bool, err error, canAsk func() bool, record func(names ...string) error) error {
	if err != nil && !had && (!wasNotAllowed(err) || !canAsk()) {
		return err
	}
	if failed := record(name); failed != nil {
		// 断られたことより、残せなかったことを伝える（次の update がまた訊く）
		if wasNotAllowed(err) {
			return failed
		}
		return errors.Join(err, failed)
	}
	return err
}

// aiTargets は、部品を入れる先の並び。入れる前後にアプリを終えてもらうことのあるデスクトップアプリは最後
func aiTargets() []aiTarget {
	var programs, apps []aiTarget
	for _, c := range aiClients {
		programs = append(programs, programTarget(c))
		if app := appOf(c); app != nil {
			apps = append(apps, appTarget(c, app))
		}
	}
	return append(programs, apps...)
}

func programTarget(c aiClient) aiTarget {
	t := aiTarget{name: c.name, title: c.title, typed: c.typed, later: c.later}
	if c.parts != nil {
		t.sight = func() (partSight, error) { return c.parts.sight(findProgram, c.command()) }
		t.put = func(bool) error { return c.parts.put(c) }
		return t
	}
	t.sight = func() (partSight, error) {
		p := c.plugin()
		access, err := p.access(findProgram)
		if err != nil {
			return sightNoAI, nil
		}
		return sightOf(p.installed(access))
	}
	t.put = func(updating bool) error {
		p := c.plugin()
		access, err := p.access(findProgram)
		if err != nil {
			return err
		}
		return p.installBundled(access, updating)
	}
	return t
}

// sightOf は、AI のプログラムが答えた、入っている版・使う設定か・読めなかった訳から、様子を決める
func sightOf(installed string, enabled bool, err error) (partSight, error) {
	switch {
	case err != nil:
		return sightUnread, err
	case installed == "":
		return sightMissing, nil
	case !enabled:
		return sightDisabled, nil
	}
	return sightIn, nil
}

// appTargetName は、AI のプログラム c のデスクトップアプリの、記録に書く名前
func appTargetName(c aiClient) string { return c.name + "-app" }

func appTarget(c aiClient, app *aiApp) aiTarget {
	return aiTarget{
		name: appTargetName(c), title: strings.TrimPrefix(app.title, "the "), typed: c.typed, later: c.later,
		sight: func() (partSight, error) {
			switch {
			case app.installed():
				return sightIn, nil
			case app.exists():
				return sightMissing, nil
			}
			return sightNoAI, nil
		},
		put: func(updating bool) error {
			return app.put(os.Stdout, updating, "matomezu plugin install "+c.typed, askYes, askYes)
		},
	}
}
