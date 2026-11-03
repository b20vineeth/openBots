FROM alpine AS base

ARG BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
ENV BUN_RUNTIME_TRANSPILER_CACHE_PATH=${BUN_RUNTIME_TRANSPILER_CACHE_PATH}
RUN apk add --no-cache libgcc libstdc++ ripgrep

FROM base AS build-amd64
COPY dist/cli-linux-x64-baseline-musl/bin/openbots /usr/local/bin/openbots

FROM base AS build-arm64
COPY dist/cli-linux-arm64-musl/bin/openbots /usr/local/bin/openbots

ARG TARGETARCH
FROM build-${TARGETARCH}
RUN ln -s openbots /usr/local/bin/openbots2 && openbots --version && openbots2 --version
ENTRYPOINT ["openbots"]
