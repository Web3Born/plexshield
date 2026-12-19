#!/bin/sh
# Tell Bing and other IndexNow search engines that your pages changed (instant discovery).
# Usage: sh scripts/indexnow.sh      (run after each deploy that changes pages)
HOST="shield.afriplexlab.xyz"
KEY="039a4ca10d8d9fbbc9c9574f1275c3b0"
URLS=$(curl -s "https://$HOST/sitemap.xml" | grep -o '<loc>[^<]*</loc>' | sed 's/<[^>]*>//g' | sed 's/.*/"&"/' | paste -sd, -)
curl -s -o /dev/null -w "IndexNow response: %{http_code} (200 or 202 means accepted)\n" -X POST "https://api.indexnow.org/IndexNow" \
  -H "Content-Type: application/json; charset=utf-8" \
  -d "{\"host\":\"$HOST\",\"key\":\"$KEY\",\"keyLocation\":\"https://$HOST/$KEY.txt\",\"urlList\":[$URLS]}"
