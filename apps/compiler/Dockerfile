ARG TEXLIVE_BASE=texlive-production

FROM debian:bookworm-slim AS tini
RUN apt-get update && apt-get install -y --no-install-recommends tini \
    && rm -rf /var/lib/apt/lists/*

FROM golang:1.26.10-bookworm AS build
WORKDIR /build
COPY apps/compiler/go.mod apps/compiler/go.sum ./
RUN go mod download
COPY apps/compiler/*.go ./
COPY apps/compiler/internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /compiler .

FROM texlive/texlive:latest-medium AS texlive-development

FROM debian:bookworm-slim AS texlive-production
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl fontconfig perl poppler-utils xz-utils \
    && rm -rf /var/lib/apt/lists/*
# A frozen TeX Live release, so rebuilding the image installs the same files.
ARG TEXLIVE_REPOSITORY=https://ftp.math.utah.edu/pub/tex/historic/systems/texlive/2025/tlnet-final
ARG TEXLIVE_INSTALLER_SHA256=311df9f1477fd90c520159d1feddc2d6270f010d8349d1f6bdb9461a93b48a5c
COPY apps/compiler/texlive.profile /tmp/install-tl/texlive.profile
RUN cd /tmp/install-tl \
    && curl -fsSL -o installer.tar.gz "$TEXLIVE_REPOSITORY/install-tl-unx.tar.gz" \
    && echo "$TEXLIVE_INSTALLER_SHA256  installer.tar.gz" | sha256sum -c - \
    && tar -xzf installer.tar.gz --strip-components=1 \
    && ./install-tl --profile texlive.profile --repository "$TEXLIVE_REPOSITORY" \
    && rm -rf /tmp/install-tl /opt/texlive/install-tl.log /opt/texlive/texmf-var/web2c/*.log
ENV PATH=/opt/texlive/bin/x86_64-linux:$PATH LANG=C.UTF-8
# Documents never run commands or write outside their project, whatever the
# compiler passes. XeTeX finds TeX Live's fonts through fontconfig, and LuaTeX's
# font database is built once here instead of in every slot.
RUN printf 'shell_escape = f\nopenout_any = p\n' >> /opt/texlive/texmf.cnf \
    && printf '<?xml version="1.0"?>\n<fontconfig>\n<dir>/opt/texlive/texmf-dist/fonts/opentype</dir>\n<dir>/opt/texlive/texmf-dist/fonts/truetype</dir>\n</fontconfig>\n' > /etc/fonts/conf.d/09-texlive.conf \
    && fc-cache -s \
    && TEXMFVAR=/opt/texlive/texmf-var luaotfload-tool --update
RUN --mount=type=bind,source=apps/compiler/testdata,target=/tmp/testdata \
    mkdir /tmp/warm && cd /tmp/warm && cp /tmp/testdata/warmup.tex . \
    && for mode in -pdf -pdfxe -pdflua; do \
    TEXMFVAR=/opt/texlive/texmf-var latexmk -norc "$mode" -silent -interaction=nonstopmode warmup.tex || exit 1; \
    latexmk -norc -C warmup.tex; \
    done && cd / && rm -rf /tmp/warm
# dvipdfmx runs Ghostscript to turn PostScript graphics, such as PSTricks, into
# PDF. It gets its own layer so the TeX Live layers above stay cached.
RUN apt-get update && apt-get install -y --no-install-recommends ghostscript \
    && rm -rf /var/lib/apt/lists/*

FROM ${TEXLIVE_BASE}
# Cloud Run starts the image with no init, so tini runs as PID 1 to reap the
# TeX processes that a timed-out compile leaves behind.
COPY --from=tini /usr/bin/tini-static /usr/bin/tini
COPY --from=build /compiler /usr/local/bin/compiler
# The service runs as root only to start each slot's TeX as that slot's account.
ENV HOST=0.0.0.0 PORT=8080 COMPILE_SANDBOX=uid COMPILE_DIR=/var/lib/texfolia-compiler
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --start-interval=1s CMD ["compiler", "healthcheck"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["compiler"]
