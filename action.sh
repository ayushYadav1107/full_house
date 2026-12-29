#!/usr/bin/env bash
# Rehearses the migrations that a pull request adds, then comments with the result. The settings come from action.yml.
set -euo pipefail

stop() {
  echo "::error::$1"
  exit 1
}

[ -n "$PULL_REQUEST" ] || stop 'This action only works on pull requests. Use "on: pull_request" in the workflow.'
# GitHub checks out the pull request already merged. The first parent of that merge is the branch it goes into.
git rev-parse -q --verify 'HEAD^2' > /dev/null || stop 'Add "fetch-depth: 2" to actions/checkout, so that the old migrations can be read.'

work=$(mktemp -d)
mkdir "$work/before"
git archive 'HEAD^1' | tar -x -C "$work/before"

# ponytail: built from source on every run. Publish an image if that becomes a nuisance.
(cd "$GITHUB_ACTION_PATH/backend" && sh ./gradlew -q bootJar)

code=0
java -jar "$GITHUB_ACTION_PATH"/backend/build/libs/migration-rehearsal-*.jar check \
  --before="$work/before" --after=. --migrations="$MIGRATIONS" --files="$FILES" --rows="$ROWS" \
  --requests-per-second="$REQUESTS_PER_SECOND" --slow-seconds="$SLOW_SECONDS" --comment="$work/comment.md" || code=$?

publish() {
  local comments="repos/$GITHUB_REPOSITORY/issues/$PULL_REQUEST/comments" old
  old=$(gh api --paginate "$comments" \
    --jq '.[] | select(.user.type == "Bot" and (.body | startswith("<!-- migration-rehearsal -->"))) | .id' | tail -n 1) || return
  if [ -s "$work/comment.md" ]; then
    if [ -n "$old" ]; then
      gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$old" -F body=@"$work/comment.md" --silent
    else
      gh api "$comments" -F body=@"$work/comment.md" --silent
    fi
  elif [ -n "$old" ] && [ "$code" = 0 ]; then
    gh api -X DELETE "repos/$GITHUB_REPOSITORY/issues/comments/$old" --silent # the migration is gone from the pull request
  fi
}

if [ -s "$work/comment.md" ]; then
  cat "$work/comment.md" >> "$GITHUB_STEP_SUMMARY"
fi
# Pull requests from forks may not comment. Their result is on the summary page of the run.
publish || echo '::warning::Could not comment on the pull request. The result is in the summary of this run. The job needs "pull-requests: write".'
exit "$code"
