#!/usr/bin/env bash

# Dev recorder entrypoint.
#
# Docker Desktop on Windows cannot hairpin WebRTC media from this container to
# the host LAN IP that LiveKit advertises (rtc.node_ip, with UDP 7882 / TCP
# 7881 published on the host). UDP to the livekit container is not reachable
# either, but TCP is, so rewrite the advertised TCP candidate
# (DEV_LAN_IP:7881) to the livekit container for processes inside THIS
# container's network namespace only. Host PC and LAN phones keep using the
# LAN IP unchanged; the DNAT rule never leaves this container.
#
# DEV_LAN_IP is rendered from deploy/dev/.env LAN_IP by compose; the livekit
# IP is resolved through the compose network DNS. If either is missing the
# recorder still starts and only the media path is affected.

set -euo pipefail

LIVEKIT_IP="$(getent hosts livekit | awk '{print $1}' | head -n 1 || true)"

if [ -n "${DEV_LAN_IP:-}" ] && [ -n "${LIVEKIT_IP}" ]; then
  echo "dev recorder: DNAT ${DEV_LAN_IP}:7881/tcp -> ${LIVEKIT_IP}:7881 (container-local WebRTC media fix)"
  iptables -t nat -A OUTPUT -p tcp -d "${DEV_LAN_IP}" --dport 7881 -j DNAT --to-destination "${LIVEKIT_IP}:7881" || true
  # UDP to the livekit container does not work on Docker Desktop today, but
  # keep the rule so media switches over automatically if that is ever fixed.
  iptables -t nat -A OUTPUT -p udp -d "${DEV_LAN_IP}" --dport 7882 -j DNAT --to-destination "${LIVEKIT_IP}:7882" || true
else
  echo "dev recorder: DEV_LAN_IP or livekit not resolvable, skipping WebRTC DNAT rules" >&2
fi

exec /entrypoint.sh "$@"
