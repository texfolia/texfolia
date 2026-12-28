#!/bin/sh
# The compiler's sandbox needs Linux, so other hosts test it in a container.
set -e
cd "$(dirname "$0")/.."
if [ "$(uname -s)" = Linux ]; then
  exec go test -race ./...
fi
# The init process reaps the child processes that the sandbox tests start.
exec docker run --rm --init \
  -v "$PWD:/src:ro" \
  -v texfolia-go-test:/root/.cache/go-build \
  -v texfolia-go-modules:/go/pkg/mod \
  -w /src golang:1.26 go test -race ./...
