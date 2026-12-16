FROM node:22-bookworm-slim AS client-build
WORKDIR /client
RUN corepack enable
COPY upstream/plugnmeet-client/package.json upstream/plugnmeet-client/pnpm-lock.yaml ./
COPY upstream/plugnmeet-client/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY upstream/plugnmeet-client/ ./
RUN pnpm run build && cp dist/assets/config_sample.js dist/assets/config.js

FROM mynaparrot/plugnmeet-server:base@sha256:0ba248499ebf4c1a8eb2a531d9529af2ff2346b09bc6cab643d16ead9d3fb3cf AS server-build
ARG TARGETARCH
WORKDIR /go/src/app
COPY upstream/plugnmeet-server/go.mod upstream/plugnmeet-server/go.sum ./
RUN go mod download
COPY upstream/plugnmeet-server/main.go ./
COPY upstream/plugnmeet-server/pkg/ pkg/
COPY upstream/plugnmeet-server/version/ version/
RUN case "$TARGETARCH" in amd64) SDK_ARCH=x64 ;; arm64) SDK_ARCH=arm64 ;; *) echo "Unsupported architecture $TARGETARCH"; exit 1 ;; esac && \
    CGO_ENABLED=1 GOOS=linux GOARCH="$TARGETARCH" \
    CGO_CFLAGS="-I$SPEECHSDK_ROOT/include/c_api" \
    CGO_LDFLAGS="-L$SPEECHSDK_ROOT/lib/$SDK_ARCH -lMicrosoft.CognitiveServices.Speech.core" \
    go build -trimpath -ldflags '-w -s -buildid=' -o plugnmeet-server main.go

FROM debian:stable-slim
RUN apt-get update && apt-get install --no-install-recommends -y wget curl ca-certificates libreoffice img2pdf ffmpeg libasound2 libssl3 libopus0 libsoxr0 libopusfile0 && rm -rf /var/lib/apt/lists/*
COPY --from=server-build /go/src/app/plugnmeet-server /usr/bin/plugnmeet-server
COPY --from=server-build /usr/local/bin/mutool /usr/bin/mutool
COPY --from=server-build /opt/speechsdk /opt/speechsdk
COPY upstream/plugnmeet-server/docker-build/docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
COPY --from=client-build /client/dist /app/client/dist
ARG TARGETARCH
ENV SPEECHSDK_ROOT=/opt/speechsdk
WORKDIR /app
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["plugnmeet-server"]
