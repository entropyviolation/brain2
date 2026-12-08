#!/usr/bin/env bash
# deploy/oracle/install-ollama.sh — Ollama on the Oracle Free VM, reachable on the tailnet only.
#
# Run ON the VM (Ubuntu or Oracle Linux, ARM), as a user with sudo:
#   bash install-ollama.sh                      # Ollama + the small models
#   bash install-ollama.sh --big                # also qwen2.5:14b-instruct (slow on CPU, about 9 GB)
#   bash install-ollama.sh --dry-run            # print what it would do
#   bash install-ollama.sh --uninstall          # stop and remove the service (models stay in /usr/share/ollama)
#
# It binds Ollama to this VM's tailnet address (100.x), never the public one, and opens no
# firewall port. Ollama has no login: anyone who can reach the port can use it. The tailnet is
# the lock. Then, on the Mac, put in .env.local:
#   BRAIN2_OLLAMA_URL=http://<this VM's tailnet ip>:11434
#   NEXT_PUBLIC_BRAIN2_OLLAMA_URL=http://<this VM's tailnet ip>:11434
# and restart the app. Leave both unset to go back to the Mac's own daemon.
#
# CPU only: a 3B model answers at a handful of words a second, a 14B one at one or two.
set -euo pipefail

MODELS=("qwen2.5:3b-instruct" "nomic-embed-text")
BIG="qwen2.5:14b-instruct"
PORT=11434
DRY=0; UNINSTALL=0; WANT_BIG=0
for a in "$@"; do
  case "$a" in
    --dry-run) DRY=1 ;; --uninstall) UNINSTALL=1 ;; --big) WANT_BIG=1 ;;
    -h|--help) sed -n 2,17p "$0"; exit 0 ;;
    *) echo "Unknown option: $a" >&2; exit 2 ;;
  esac
done
run() { echo "+ $*"; [ "$DRY" = 1 ] || "$@"; }
say() { printf '\n== %s\n' "$1"; }

[ "$(uname -s)" = Linux ] || { echo "Run this on the Oracle VM, not the Mac." >&2; exit 1; }
SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo"
DROPIN=/etc/systemd/system/ollama.service.d/brain2.conf

if [ "$UNINSTALL" = 1 ]; then
  say "Remove"
  run $SUDO systemctl disable --now ollama || true
  run $SUDO rm -f "$DROPIN"
  run $SUDO systemctl daemon-reload
  echo "Service stopped. The binary and models are left. To delete models: sudo rm -rf /usr/share/ollama/.ollama/models"
  exit 0
fi

say "Tailnet"
command -v tailscale >/dev/null || { echo "Tailscale is not installed. Set up the VM first: docs/ORACLE_CAPTURE_BOX.md" >&2; exit 1; }
TS_IP="$(tailscale ip -4 2>/dev/null | head -1 || true)"
[[ "$TS_IP" == 100.* ]] || { echo "This VM has no tailnet address. Run: sudo tailscale up" >&2; exit 1; }
echo "tailnet address $TS_IP"

say "Memory"
MEM_GB=$(awk '/MemTotal/ {printf "%d", $2/1048576}' /proc/meminfo)
echo "${MEM_GB} GB RAM"
[ "$MEM_GB" -ge 6 ] || echo "Under 6 GB: even the 3B model may not fit. Give this VM more of the free 24 GB in the Oracle console."
if [ "$WANT_BIG" = 1 ]; then
  if [ "$MEM_GB" -ge 16 ]; then MODELS+=("$BIG"); else echo "Skipping $BIG: it wants 16 GB or more."; fi
fi

say "Ollama"
if command -v ollama >/dev/null; then
  echo "have $(ollama --version 2>/dev/null | tail -1)"
else
  echo "Installing from ollama.com (the official script)."
  if [ "$DRY" = 1 ]; then echo "+ curl -fsSL https://ollama.com/install.sh | sh"; else curl -fsSL https://ollama.com/install.sh | sh; fi
fi

say "Service: tailnet only"
CONF="[Unit]
After=network-online.target tailscaled.service
Wants=network-online.target tailscaled.service

[Service]
Environment=OLLAMA_HOST=${TS_IP}:${PORT}
Environment=OLLAMA_KEEP_ALIVE=30m
Environment=OLLAMA_NUM_PARALLEL=1
Environment=OLLAMA_MAX_LOADED_MODELS=2
# Wait (up to ~2 min) for the tailnet address, as brain2-capture.service does.
ExecStartPre=/bin/sh -c 'i=0; while [ \$\$i -lt 60 ]; do ip -4 -o addr show dev tailscale0 | grep -q \"inet ${TS_IP}/\" && exit 0; i=\$\$((i+1)); sleep 2; done; echo \"tailnet address ${TS_IP} not up\" >&2; exit 1'
TimeoutStartSec=150
Restart=always
RestartSec=3
"
echo "$DROPIN:"; echo "$CONF"
if [ "$DRY" = 0 ]; then
  $SUDO mkdir -p "$(dirname "$DROPIN")"
  printf '%s' "$CONF" | $SUDO tee "$DROPIN" >/dev/null
fi
run $SUDO systemctl daemon-reload
run $SUDO systemctl enable ollama
run $SUDO systemctl restart ollama

if [ "$DRY" = 0 ]; then
  for _ in $(seq 1 30); do curl -fs "http://${TS_IP}:${PORT}/api/tags" >/dev/null && break; sleep 2; done
  curl -fs "http://${TS_IP}:${PORT}/api/tags" >/dev/null || { echo "Ollama did not answer on ${TS_IP}:${PORT}. See: journalctl -u ollama -n 50" >&2; exit 1; }
  if curl -fs -m 3 "http://127.0.0.1:${PORT}/api/tags" >/dev/null 2>&1; then echo "Note: also answering on 127.0.0.1 (fine, local only)."; fi
fi

say "Models"
export OLLAMA_HOST="${TS_IP}:${PORT}"
HAVE="$( [ "$DRY" = 1 ] || ollama list 2>/dev/null || true)"
for m in "${MODELS[@]}"; do
  if grep -q "^$m" <<<"$HAVE"; then echo "have $m"; else run ollama pull "$m"; fi
done

say "Done"
echo "Ollama answers at http://${TS_IP}:${PORT} on the tailnet only."
echo "On the Mac, in .env.local:"
echo "  BRAIN2_OLLAMA_URL=http://${TS_IP}:${PORT}"
echo "  NEXT_PUBLIC_BRAIN2_OLLAMA_URL=http://${TS_IP}:${PORT}"
echo "Check from the Mac: curl -s http://${TS_IP}:${PORT}/api/tags"
