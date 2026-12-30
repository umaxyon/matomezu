// npm の包みの全文（shimHead・nodeShims・exeShim）は、npm の cmd-shim（github.com/npm/cmd-shim の lib/index.js、5.0.0〜9.0.2）が書く物と同じ。その許諾文:
//
// The ISC License
//
// Copyright (c) npm, Inc. and Contributors
//
// Permission to use, copy, modify, and/or distribute this software for any
// purpose with or without fee is hereby granted, provided that the above
// copyright notice and this permission notice appear in all copies.
//
// THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
// WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
// MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
// ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
// WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
// ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
// IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

//go:build windows

package ptyrun

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// shimHead は、npm の包み（cmd-shim が書く .cmd）の初めの行
const shimHead = "@ECHO off\nGOTO start\n:find_dp0\nSET dp0=%~dp0\nEXIT /b\n:start\nSETLOCAL\nCALL :find_dp0\n"

// npm の包みの全文（<program> は中のプログラムの場所）。似ているだけの包みを、書いてある事を落として起動しないよう、全文が同じ物だけを読む。
// node への引数や環境変数を書いた包みは、この形にならない
var (
	// nodeShims は、中のプログラムを node で動かす包み（cmd-shim 5.0.0〜9.0.1 と 9.0.2 の形）
	nodeShims = []string{
		shimHead + "\nIF EXIST \"%dp0%\\node.exe\" (\n  SET \"_prog=%dp0%\\node.exe\"\n) ELSE (\n  SET \"_prog=node\"\n  SET PATHEXT=%PATHEXT:;.JS;=;%\n)\n\n" +
			"endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\<program>\" %*\n",
		shimHead + "\nIF EXIST \"%dp0%\\node.exe\" (\n  SET \"_prog=%dp0%\\node.exe\"\n) ELSE (\n  SET \"_prog=node\"\n)\n\n" +
			"endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & set PATHEXT=%PATHEXT:;.JS;=;% & \"%_prog%\"  \"%dp0%\\<program>\" %*\n",
	}
	// exeShim は、中のプログラムを直に動かす包み
	exeShim = shimHead + "\"%dp0%\\<program>\"   %*\n"
)

// plainPlace は、cmd.exe が書いたとおりに読む、引用の中の場所（ASCII でない字は、cmd.exe が端末の文字コードで読み、別の場所になりうる）
var plainPlace = regexp.MustCompile(`^[ !#$&-~]+$`)

// npmShimCommand は、npm の包み wrapper が起動する物（実行ファイルと、node で動かすならそのファイル）。
// ほかの包みと、中のプログラムが決まらない包みは error。
// 包みは node を探すとき PATHEXT から .JS を外す（node.js という名のファイルを選ばないため）。ここでは .exe だけを選ぶので、PATHEXT は変えない。
// そのため、包みが外した PATHEXT を中のプログラムにも渡す形（9.0.2）でも、利用者の PATHEXT がそのまま渡る
// itself は、node が中継（Volta など）でも、それが動かす node の実行ファイル（nodeItself）
func npmShimCommand(wrapper string, itself func(node string) (string, error)) ([]string, error) {
	wrapper, err := filepath.Abs(wrapper)
	if err != nil {
		return nil, err
	}
	b, err := os.ReadFile(wrapper)
	if err != nil {
		return nil, err
	}
	text := strings.ReplaceAll(string(b), "\r\n", "\n")
	dir := filepath.Dir(wrapper)
	if place, ok := shimProgram(text, exeShim); ok && isExe(place) {
		program := filepath.Join(dir, place)
		return []string{program}, needFile(wrapper, program)
	}
	for _, shim := range nodeShims {
		place, ok := shimProgram(text, shim)
		if !ok {
			continue
		}
		program := filepath.Join(dir, place)
		if err := needFile(wrapper, program); err != nil {
			return nil, err
		}
		node := filepath.Join(dir, "node.exe")
		if _, err := os.Lstat(node); err == nil {
			// 包みは、隣に node.exe という名の物があれば、いつもそれを使う
			if err := needFile(wrapper, node); err != nil {
				return nil, err
			}
		} else if !errors.Is(err, fs.ErrNotExist) {
			return nil, err
		} else {
			// 今のフォルダの node は選ばれない（exec.ErrDot）
			if node, err = exec.LookPath("node"); err != nil || !isExe(node) {
				return nil, fmt.Errorf("%s needs node.exe, which was not found on PATH, so the AI was not started", wrapper)
			}
		}
		if node, err = itself(node); err != nil {
			return nil, fmt.Errorf("%s needs node.exe, which did not tell where it is, so the AI was not started: %w", wrapper, err)
		}
		return []string{node, program}, nil
	}
	return nil, errors.New(wrapper + " is a batch file, and Windows cuts its arguments at the first line break, so the AI was not started. " +
		"Start it without line breaks and paste the text after it opens, or install a version of this AI that is an .exe.")
}

// nodeItselfWait は、node に実行ファイルの場所を訊いて待つ上限
const nodeItselfWait = 20 * time.Second

// nodeItself は、node を起動したときに動く node の実行ファイル。
// node を選ぶ中継（Volta の node.exe など）は、引数を cmd.exe に通して改行から後ろを落とすので、中継を通さずに起動するために訊く
func nodeItself(node string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), nodeItselfWait)
	defer cancel()
	out, err := exec.CommandContext(ctx, node, "-p", "process.execPath").Output()
	if err != nil {
		return "", err
	}
	itself := strings.TrimSpace(string(out))
	if info, err := os.Stat(itself); err != nil || !info.Mode().IsRegular() || !filepath.IsAbs(itself) || !isExe(itself) {
		return "", errors.New("it answered something other than the place of an .exe")
	}
	return itself, nil
}

// shimProgram は、包みの全文 text が形 shim なら、中のプログラムの場所（包みのフォルダから）
func shimProgram(text, shim string) (string, bool) {
	before, after, _ := strings.Cut(shim, "<program>")
	rest, ok := strings.CutPrefix(text, before)
	if !ok {
		return "", false
	}
	place, ok := strings.CutSuffix(rest, after)
	return place, ok && plainPlace.MatchString(place)
}

func isExe(path string) bool { return strings.EqualFold(filepath.Ext(path), ".exe") }

func needFile(wrapper, program string) error {
	if info, err := os.Stat(program); err != nil || !info.Mode().IsRegular() {
		return fmt.Errorf("%s starts %s, which was not found, so the AI was not started", wrapper, program)
	}
	return nil
}
