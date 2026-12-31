PYTHON ?= python3
MKDOCS ?= mkdocs
SKILL_DIR := skills/doc-driven-workflow

.PHONY: status lint git-status check build serve export clean

status:
	$(PYTHON) $(SKILL_DIR)/scripts/project_status.py

lint:
	$(PYTHON) $(SKILL_DIR)/scripts/doc_lint.py

git-status:
	$(PYTHON) $(SKILL_DIR)/scripts/git_manager.py status

# 本地严格校验：构建到系统临时目录并自动清理，不产出 site/
# site/ 仅由 GitHub Actions 构建并部署，永不进入 Git
check:
	@tmp=$$(mktemp -d); trap 'rm -rf "$$tmp"' EXIT; \
	$(MKDOCS) build --strict --site-dir "$$tmp"

build: check

serve:
	$(MKDOCS) serve

export:
	$(PYTHON) $(SKILL_DIR)/scripts/export_skill.py --force

clean:
	rm -rf dist
