#!/usr/bin/env bash
# Prints how many bytes the Go port adds to the compiler binary, built the way
# apps/compiler/Dockerfile builds it. Works on a copy; apps/compiler is left
# as it is.
#
#   bash bench/go/compiler-size.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cp -r "$root/apps/compiler" "$work/compiler"
rm -f "$work/compiler/compiler"
cp -r "$here" "$work/latexlog"
cd "$work/compiler"

build() {
  CGO_ENABLED=0 GOWORK=off go build -buildvcs=false -trimpath -ldflags='-s -w' -o "$1" .
  stat -c%s "$1"
}

base=$(build "$work/base")
cat > latexlog_link.go <<'GO'
package main

import (
	"os"

	"github.com/texfolia/texfolia/packages/latex-log/bench/go/latexlog"
)

// Links the parser in, as the compiler would call it after latexmk.
func init() {
	if len(os.Args) > 2 && os.Args[1] == "parse-log" {
		encoded, _ := latexlog.ParseJSON(os.Args[2], latexlog.Options{})
		os.Stdout.Write(encoded)
		os.Exit(0)
	}
}
GO
module=github.com/texfolia/texfolia/packages/latex-log/bench/go
go mod edit -require="$module@v0.0.0" -replace="$module=../latexlog"
linked=$(build "$work/linked")
printf '{"compilerBytes": %d, "withParserBytes": %d, "addedBytes": %d}\n' \
  "$base" "$linked" $((linked - base))
