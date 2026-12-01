# Builds the Rust port to WASM with wasm-bindgen, like packages/tex-fmt.
FROM rust:1.88-bookworm AS builder

ARG WASM_BINDGEN_VERSION=0.2.114
# 3 for speed; "z" for size (build.sh --small).
ARG OPT_LEVEL=3

RUN rustup target add wasm32-unknown-unknown \
  && cargo install --locked wasm-bindgen-cli --version "${WASM_BINDGEN_VERSION}"

WORKDIR /build
COPY Cargo.toml Cargo.lock* ./
COPY src src

RUN CARGO_PROFILE_RELEASE_OPT_LEVEL="${OPT_LEVEL}" cargo build --target wasm32-unknown-unknown --release --lib \
  && cargo test --release \
  && mkdir -p /out && cp Cargo.lock /out/ \
  && wasm-bindgen --target web --out-dir /out --out-name latex_log \
    target/wasm32-unknown-unknown/release/latex_log_bench.wasm

FROM scratch AS export
COPY --from=builder /out/ /
