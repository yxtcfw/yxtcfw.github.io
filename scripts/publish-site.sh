#!/usr/bin/env bash
# 分发单元发布：把原地分发后的 dist/<id>/ 推送到目标仓库的指定分支。
# 用法：scripts/publish-site.sh <site-id> <owner/repo> <branch>
# 仓库与分支由 CI 从该站 site.config.json 传入，本脚本零硬编码仓库名。
# 前置：npm run build && node scripts/distribute-site.mjs <site-id>。
set -euo pipefail

SITE_ID="${1:-}"
REPO_SLUG="${2:-}"
BRANCH="${3:-}"

if [ -z "$SITE_ID" ] || [ -z "$REPO_SLUG" ] || [ -z "$BRANCH" ]; then
  echo "用法：publish-site.sh <site-id> <owner/repo> <branch>" >&2
  exit 2
fi
if ! [[ "$SITE_ID" =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
  echo "站点 id 非法：$SITE_ID" >&2
  exit 2
fi
if ! [[ "$REPO_SLUG" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]; then
  echo "仓库名非法：$REPO_SLUG（应为 owner/repo）" >&2
  exit 2
fi
if ! [[ "$BRANCH" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]]; then
  echo "分支名非法：$BRANCH" >&2
  exit 2
fi

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$PROJECT_ROOT/dist/$SITE_ID"

if [ ! -d "$OUT_DIR" ]; then
  echo "缺少分发产物：$OUT_DIR（请先运行 npm run build && node scripts/distribute-site.mjs $SITE_ID）" >&2
  exit 3
fi

# 远程地址：CI 用 HTTPS + PAT；本地默认 SSH。
# 兼容 GIT_REMOTE_TOKEN 与 SITE_PAT 两种变量名，避免 workflow 与脚本口径分叉。
TOKEN="${GIT_REMOTE_TOKEN:-${SITE_PAT:-}}"
if [ -n "$TOKEN" ]; then
  REMOTE="https://x-access-token:${TOKEN}@github.com/${REPO_SLUG}.git"
else
  REMOTE="git@github.com:${REPO_SLUG}.git"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

cd "$TMP_DIR"
git init -q
git config user.name  "site-publisher"
git config user.email "site-publisher@users.noreply.github.com"

# 拷贝产物（含隐藏文件如 CNAME），到临时仓库根。
shopt -s dotglob nullglob
cp -R "$OUT_DIR"/* "$TMP_DIR"/
shopt -u dotglob nullglob

git add -A
if git diff --cached --quiet; then
  echo "[publish] $SITE_ID 无变更，跳过推送"
  exit 0
fi
git commit -q -m "deploy: $SITE_ID site build $(date -u +%Y%m%dT%H%M%SZ)"

# 强制推送到目标分支（产物仓以构建结果为唯一真源）。
if [ -n "${GIT_SSH_COMMAND:-}" ]; then
  git push --force "$REMOTE" "HEAD:refs/heads/$BRANCH"
else
  GIT_SSH_COMMAND="ssh -i ${HOME}/.ssh/id_ed25519_kb -o IdentitiesOnly=yes" \
    git push --force "$REMOTE" "HEAD:refs/heads/$BRANCH"
fi

echo "[publish] $SITE_ID -> $REPO_SLUG@$BRANCH done"
