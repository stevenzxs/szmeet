# Dev overlay for the local plugnmeet-recorder image.
#
# The runtime stages intentionally mirror upstream/plugnmeet-recorder/docker-build/Dockerfile;
# keep them in sync when the upstream build changes (scripts/verify-builds.mjs builds the
# plain upstream variant and would catch drift in compilation, not in packaging).
#
# Compared to the plain image this adds iptables and swaps the entrypoint for
# deploy/dev/recorder-entrypoint.sh, which works around Docker Desktop on Windows:
# WebRTC media cannot hairpin from a container to the host LAN IP that LiveKit
# advertises (rtc.node_ip), so the advertised TCP candidate is rewritten to the
# livekit container inside this container's own network namespace only.

FROM golang:1.27 AS builder

ARG TARGETPLATFORM
ARG TARGETARCH
RUN echo building for "$TARGETPLATFORM"

WORKDIR /go/src/app

COPY upstream/plugnmeet-recorder/main.go upstream/plugnmeet-recorder/go.mod upstream/plugnmeet-recorder/go.sum ./
# download if above files changed
RUN go mod download

# Copy the go source
COPY upstream/plugnmeet-recorder/pkg/ pkg/
COPY upstream/plugnmeet-recorder/version/ version/

RUN CGO_ENABLED=0 GOOS=linux GOARCH=$TARGETARCH GO111MODULE=on \
    go build -trimpath -ldflags '-w -s -buildid=' \
    -a -o plugnmeet-recorder main.go

FROM mynaparrot/plugnmeet-recorder:base

# copy files
COPY --from=builder /go/src/app/plugnmeet-recorder /usr/bin/plugnmeet-recorder
COPY upstream/plugnmeet-recorder/docker-build/entrypoint.sh /
RUN chmod +x /entrypoint.sh

RUN apt-get update \
    && apt-get install -y --no-install-recommends iptables \
    && rm -rf /var/lib/apt/lists/*

COPY deploy/dev/recorder-entrypoint.sh /usr/local/bin/dev-recorder-entrypoint.sh
RUN chmod +x /usr/local/bin/dev-recorder-entrypoint.sh

ENV PATH=${PATH}:/chrome
ENTRYPOINT ["/usr/local/bin/dev-recorder-entrypoint.sh"]
