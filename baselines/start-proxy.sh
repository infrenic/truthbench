#!/usr/bin/env bash
# (Re)starts the shared model proxy (baselines/proxy.py) on :8899 and waits until it answers.
# Needs NVIDIA_API_KEY in the environment. Behind TLS inspection, point SSL_CERT_FILE at your CA bundle.
cd "$(dirname "$0")/.."
mkdir -p logs
for pid in $(ps -eo pid,args | awk '/python3? baselines\/proxy\.py/ && !/awk/ {print $1}'); do kill "$pid"; done
sleep 1
SSL_CERT_FILE=${SSL_CERT_FILE:-/etc/ssl/certs/ca-certificates.crt} nohup uv run --project baselines/graphrag python baselines/proxy.py > logs/proxy.log 2>&1 &
for i in $(seq 1 60); do curl -s localhost:8899/stats >/dev/null && { curl -s localhost:8899/stats; echo; exit 0; }; sleep 2; done
echo "proxy did not start (see logs/proxy.log)"; exit 1
