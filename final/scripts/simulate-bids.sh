#!/usr/bin/env sh
set -eu

BASE="${1:-http://127.0.0.1:8787}"
BIDDERS="${2:-12}"

post() {
  curl -sS -X POST -H 'content-type: application/json' -d "$2" "$BASE$1"
  printf '\n'
}

post /api/configure '{"itemName":"curl 搶標 demo","startingPrice":1000,"minIncrement":100,"durationSeconds":60}'
post /api/start '{}'

i=1
while [ "$i" -le "$BIDDERS" ]; do
  amount=$((1000 + i * 100))
  post /api/bid "{\"nickname\":\"curl-bidder-$i\",\"amount\":$amount}" &
  i=$((i + 1))
done
wait

curl -sS "$BASE/api/state"
printf '\n'
post /api/draw '{}'
