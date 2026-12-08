# The benchmark baseline: upstream MIT tex-fmt (WGUNDERWOOD/tex-fmt) built for
# WebAssembly exactly as @texfolia/fmt shipped it before NAT-598. Not shipped.
FROM rust:1.88-bookworm AS builder

ARG TEX_FMT_VERSION=0.5.7
ARG WASM_BINDGEN_VERSION=0.2.114

RUN rustup target add wasm32-unknown-unknown \
  && cargo install --locked wasm-bindgen-cli --version "${WASM_BINDGEN_VERSION}"

WORKDIR /build

RUN curl -fsSL "https://github.com/WGUNDERWOOD/tex-fmt/archive/refs/tags/v${TEX_FMT_VERSION}.tar.gz" \
    | tar -xz --strip-components=1

# Record every key upstream's config parser reads, for the wrapper's drift test.
RUN mkdir -p /out \
  && { printf '{\n  "version": "%s",\n  "keys": [\n' "${TEX_FMT_VERSION}"; \
       tr -s ' \n' ' ' < src/config.rs \
         | grep -oE '(\.get|parse_array_string)\( ?"[a-z-]+"' \
         | grep -oE '"[a-z-]+"' | sort -u | sed 's/^/    /;$!s/$/,/'; \
       printf '  ]\n}\n'; } > /out/config-keys.json

RUN CARGO_PROFILE_RELEASE_LTO=true \
    CARGO_PROFILE_RELEASE_PANIC=abort \
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 \
    CARGO_PROFILE_RELEASE_STRIP=true \
    cargo build \
    --target wasm32-unknown-unknown \
    --release \
    --lib \
    --features wasm

RUN wasm-bindgen \
    --target web \
    --out-dir /out \
    --out-name tex_fmt \
    target/wasm32-unknown-unknown/release/tex_fmt.wasm

FROM scratch AS export
COPY --from=builder /out/tex_fmt.js /
COPY --from=builder /out/tex_fmt.d.ts /
COPY --from=builder /out/tex_fmt_bg.wasm /
COPY --from=builder /out/tex_fmt_bg.wasm.d.ts /
COPY --from=builder /out/config-keys.json /
