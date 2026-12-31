#!/usr/bin/env bash
# Rehearses the database upgrades of a real project again, and writes one report each. Needs Docker, Java 21 and git.
#
#   bash findings/run.sh umami            all of them
#   bash findings/run.sh umami v2.11.0    just one
#   PLANS=1 bash findings/run.sh umami    only writes down what would be rehearsed, for npm run forecast in frontend
set -euo pipefail
cd "$(dirname "$0")"

project=${1:-}
only=${2:-}
# Each line: name of the report, last migration before the upgrade, last migration after it.
# If the folder "safer" has a file with that name, that file is rehearsed instead.
case $project in
  umami)
    repository=https://github.com/umami-software/umami
    commit=71b7be542490e6b7b342e4cf6873af592fbc1833
    folder=prisma/migrations
    upgrades='v2.3.0 1 2
v2.5.0 2 3
v2.11.0 4 5
v2.11.0-safer 4 5
v2.11.2 5 6
v2.14.0 6 7
v2.18.0 7 10
v3.1.0 14 19
v3.3.0 20 23'
    ;;
  mattermost)
    repository=https://github.com/mattermost/mattermost
    commit=9822009f4e66348d0fb9dfeee116f7a8a854ce2e
    folder=server/channels/db/migrations/postgres
    upgrades='v6.0.0 55 66
v6.7.0 78 82
v7.5.0 93 95
v7.9.0 101 104
v9.0.0 109 111
v11.8.0 171 184
v12.0.0 213 234'
    ;;
  *)
    echo 'Say which project: umami or mattermost.'
    exit 1
    ;;
esac

(cd ../backend && sh ./gradlew -q bootJar)

work=.work/$project
if [ ! -d "$work/source/$folder" ]; then
  # Only the migrations, not the whole project.
  git init -q "$work/source"
  git -C "$work/source" remote add origin "$repository"
  git -C "$work/source" sparse-checkout set --no-cone "$folder/"
  git -C "$work/source" fetch -q --depth 1 --filter=blob:none origin "$commit"
  git -C "$work/source" checkout -q FETCH_HEAD
fi

while read -r name old new; do
  if [ -n "$only" ] && [ "$only" != "$name" ]; then
    continue
  fi
  echo "== $project $name"
  rm -rf "$work/before" "$work/after"
  mkdir -p "$work/before/migrations" "$work/before/rehearsal" "$work/after/migrations"
  for file in "$work/source/$folder"/[0-9]*; do
    number=${file##*/}
    number=$((10#${number%%_*}))
    if [ "$number" -le "$old" ]; then cp -r "$file" "$work/before/migrations/"; fi
    if [ "$number" -le "$new" ]; then cp -r "$file" "$work/after/migrations/"; fi
  done
  if [ -f "$project/safer/$name.sql" ]; then
    rm -r "$work/after/migrations"
    cp -r "$work/before/migrations" "$work/after/migrations"
    cp "$project/safer/$name.sql" "$work/after/migrations/$name.sql"
  fi
  # The tables changed over time. "--- from 02 until 05" starts a part that is only for databases with those migrations.
  for file in "$project"/*.sql; do
    awk -v at="$old" '/^--- / { on = 1; for (i = 2; i < NF; i++) if ($i == "from" && at < $(i + 1) + 0 || $i == "until" && at > $(i + 1) + 0) on = 0; next }
      NR == 1 { on = 1 } on' "$file" > "$work/before/rehearsal/${file##*/}"
  done
  java -jar ../backend/build/libs/migration-rehearsal-*[0-9].jar check --before="$work/before" --after="$work/after" \
    --migrations=migrations --files=rehearsal --rows="${ROWS:-1000000}" --requests-per-second=200 --slow-seconds=0 \
    --comment="$project/$name.md" ${PLANS:+--plan="$work/$name.json"} < /dev/null || true # a red result is a result
done <<< "$upgrades"
