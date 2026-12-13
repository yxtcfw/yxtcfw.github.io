"""M1 取数层：commit SHA 固定 URL + manifest 比对 + 主备降级。

纪律（来自 mature-projects 调研 2.2）：
1. 生产 URL 必须 commit SHA 固定，分支/tag/短 SHA 一律拒绝；
2. manifest built_at 只用于发现新版本，不替代 SHA；
3. 连接失败 / 404 / 429 / 5xx 才切镜像；401 / 403 / 大小或摘要错误不降级；
4. 分片全部校验通过后才原子写入，manifest 最后写；
5. 默认零网络，CLI 需显式 --network，测试注入 http_fn。

http_fn 契约：http_fn(url: str, timeout: float) -> (status: int, body: bytes|str)。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from paths import add_source_root_arg, output_data_path, shard_path, source_root_from_args

SUPPORTED_SCHEMA = "kb/v1"
SHA_RE = re.compile(r"^[0-9a-f]{40}$")
HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
MANIFEST_PATH = "data/manifest.json"
PRIMARY_HOST = "cdn.jsdelivr.net"
BACKUP_HOST = "gcore.jsdelivr.net"
MAX_BYTES = 8 * 1024 * 1024
DEFAULT_TIMEOUT = 10.0
NO_FALLBACK_STATUSES = (401, 403)


class FetchError(Exception):
    """取数层通用失败。"""


class NoFallbackError(FetchError):
    """鉴权或完整性问题：禁止切镜像重试。"""


class MirrorsExhaustedError(FetchError):
    """可重试故障耗尽所有镜像。"""


class ManifestError(FetchError):
    """manifest 缺失、格式非法或版本不兼容。"""


def validate_repo(repo: str) -> str:
    value = str(repo or "").strip()
    if not REPO_RE.match(value):
        raise FetchError(f"repo 非法（期望 owner/name）：{value!r}")
    return value


def validate_commit(commit: str) -> str:
    """只接受完整 40 位 SHA，拒绝分支 / tag / 短 SHA。"""
    value = str(commit or "").strip().lower()
    if not SHA_RE.match(value):
        raise FetchError("commit 必须是 40 位十六进制 SHA（拒绝分支、tag、短 SHA）")
    return value


def normalize_path(path: str) -> str:
    if not isinstance(path, str) or not path.strip():
        raise FetchError("分片路径不能为空")
    value = path.strip()
    if "\\" in value or value.startswith("/"):
        raise FetchError(f"分片路径必须是 data/ 下的相对 POSIX 路径：{value!r}")
    parts = value.split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise FetchError(f"分片路径含非法段：{value!r}")
    if parts[0] != "data":
        raise FetchError(f"分片必须在 data/ 下：{value!r}")
    return value


def cdn_urls(repo: str, commit: str, path: str,
             self_hosted: str | None = None) -> list[str]:
    """生成固定 SHA 的主备 URL；自建域名放在最后，仍需摘要校验。"""
    repo = validate_repo(repo)
    commit = validate_commit(commit)
    rel = normalize_path(path)
    suffix = f"/gh/{repo}@{commit}/{rel}"
    urls = [f"https://{PRIMARY_HOST}{suffix}", f"https://{BACKUP_HOST}{suffix}"]
    if self_hosted:
        base = str(self_hosted).strip().rstrip("/")
        if not base.startswith("https://"):
            raise FetchError("自建源必须是 https:// 开头")
        urls.append(f"{base}/{rel}")
    return urls


def default_http_get(url: str, timeout: float = DEFAULT_TIMEOUT) -> tuple[int, bytes]:
    request = urllib.request.Request(url, headers={"User-Agent": "kb-project-fetch/1.0"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return int(response.status), response.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as exc:
        return int(exc.code), b""


def fetch_bytes(urls: list[str], *, http_fn: Callable | None = None,
                expected_sha256: str | None = None,
                expected_size: int | None = None,
                timeout: float = DEFAULT_TIMEOUT) -> dict:
    """按 URL 顺序取数；返回实际命中的 URL 与摘要。

    401/403、体积超限、大小不符、摘要不符 → NoFallbackError（不切镜像）。
    其余非 200 与网络异常 → 切下一个镜像；全部失败 → MirrorsExhaustedError。
    """
    if http_fn is None:
        raise FetchError("零网络模式：注入 http_fn 或 CLI 显式加 --network")
    if expected_sha256 is not None:
        expected_sha256 = str(expected_sha256).lower()
        if not HEX64_RE.match(expected_sha256):
            raise NoFallbackError("期望摘要必须是 64 位十六进制")
    if expected_size is not None:
        expected_size = int(expected_size)
        if expected_size < 0:
            raise NoFallbackError("期望大小不能为负数")

    attempts: list[str] = []
    for url in urls:
        try:
            status, body = http_fn(url, timeout)
            status = int(status)
        except Exception as exc:  # 网络异常、超时等统一视为可重试
            attempts.append(f"{url}: {type(exc).__name__}")
            continue
        if status in NO_FALLBACK_STATUSES:
            raise NoFallbackError(f"鉴权失败不降级：{url} -> HTTP {status}")
        if status != 200:
            attempts.append(f"{url}: HTTP {status}")
            continue
        if isinstance(body, str):
            body = body.encode("utf-8")
        if not isinstance(body, (bytes, bytearray)):
            attempts.append(f"{url}: 响应体类型非法")
            continue
        body = bytes(body)
        if len(body) > MAX_BYTES:
            raise NoFallbackError(f"体积超限不降级：{url}（{len(body)} > {MAX_BYTES}）")
        digest = hashlib.sha256(body).hexdigest()
        if expected_size is not None and len(body) != expected_size:
            raise NoFallbackError(
                f"大小不符不降级：{url}（期望 {expected_size}，实得 {len(body)}）")
        if expected_sha256 is not None and digest != expected_sha256:
            raise NoFallbackError(f"摘要不符不降级：{url}")
        return {"body": body, "url": url, "sha256": digest, "size": len(body)}

    raise MirrorsExhaustedError("全部镜像失败：" + "; ".join(attempts))


def parse_built_at(value: Any) -> datetime:
    if not isinstance(value, str) or not value.strip():
        raise ManifestError("built_at 缺失或非法")
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise ManifestError(f"built_at 无法解析：{value!r}") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def validate_manifest(doc: Any) -> dict:
    if not isinstance(doc, dict):
        raise ManifestError("manifest 必须是 JSON 对象")
    if doc.get("schema_version") != SUPPORTED_SCHEMA:
        raise ManifestError(f"schema_version 不兼容：{doc.get('schema_version')!r}")
    try:
        if int(doc.get("_v", 0)) < 1:
            raise ManifestError("_v 必须 >= 1")
    except (TypeError, ValueError) as exc:
        raise ManifestError("_v 非法") from exc
    parse_built_at(doc.get("built_at"))
    shards = doc.get("shards")
    if not isinstance(shards, list) or not shards:
        raise ManifestError("shards 必须是非空数组")
    seen: set[str] = set()
    for shard in shards:
        if not isinstance(shard, dict):
            raise ManifestError("shard 必须是对象")
        rel = normalize_path(shard.get("path"))
        if rel == MANIFEST_PATH:
            raise ManifestError("shard 不允许覆盖 manifest 自身")
        if rel in seen:
            raise ManifestError(f"shard 路径重复：{rel}")
        seen.add(rel)
        if not HEX64_RE.match(str(shard.get("sha256", "")).lower()):
            raise ManifestError(f"shard 摘要非法：{rel}")
        size = shard.get("size")
        if not isinstance(size, int) or isinstance(size, bool) or size < 0:
            raise ManifestError(f"shard size 非法：{rel}")
        count = shard.get("count", 0)
        if not isinstance(count, int) or isinstance(count, bool) or count < 0:
            raise ManifestError(f"shard count 非法：{rel}")
    return doc


def load_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def atomic_write_bytes(path: Path, body: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(body)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def compare_built_at(local: dict, remote: dict) -> str:
    """比较远端相对本地：newer / same / older。"""
    local_at = parse_built_at(local.get("built_at"))
    remote_at = parse_built_at(remote.get("built_at"))
    if remote_at > local_at:
        return "newer"
    if remote_at < local_at:
        return "older"
    return "same"


def sync(root: Path | str, repo: str, commit: str, *,
         http_fn: Callable | None = None, self_hosted: str | None = None,
         timeout: float = DEFAULT_TIMEOUT, check_only: bool = False,
         manifest_sha256: str | None = None,
         source_root: Path | None = None) -> dict:
    """取数并按需更新本地分片。返回结构化报告；零写真实仓库由调用方控制 root。"""
    repo = validate_repo(repo)
    commit = validate_commit(commit)
    root = Path(root).resolve()
    manifest_local = output_data_path("manifest.json", root)
    local = load_json(manifest_local)
    if local is None:
        raise ManifestError(f"本地 manifest 缺失：{manifest_local}")
    validate_manifest(local)

    manifest_urls = cdn_urls(repo, commit, MANIFEST_PATH, self_hosted)
    remote_resp = fetch_bytes(
        manifest_urls, http_fn=http_fn, timeout=timeout,
        expected_sha256=manifest_sha256,
    )
    try:
        remote = json.loads(remote_resp["body"].decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ManifestError("远端 manifest 不是合法 UTF-8 JSON") from exc
    validate_manifest(remote)

    relation = compare_built_at(local, remote)
    digest_drift = False
    if relation == "same":
        # 同一秒内重建可能得到相同 built_at；用分片摘要兜底，避免漏更新。
        local_digests = {s["path"]: s["sha256"] for s in local["shards"]}
        digest_drift = any(
            s["path"] not in local_digests or local_digests[s["path"]] != s["sha256"]
            for s in remote["shards"]
        )
        if digest_drift:
            relation = "newer"
    report: dict[str, Any] = {
        "status": "pending",
        "relation": relation,
        "digest_drift": digest_drift,
        "local_built_at": local["built_at"],
        "remote_built_at": remote["built_at"],
        "source": {
            "repo": repo,
            "commit": commit,
            "manifest_url": remote_resp["url"],
            "manifest_sha256": remote_resp["sha256"],
        },
        "shards": [],
    }
    if relation == "same":
        report["status"] = "current"
        return report
    if relation == "older":
        report["status"] = "older"
        return report
    if check_only:
        report["status"] = "update_available"
        return report

    staged: list[tuple[str, dict]] = []
    for shard in remote["shards"]:
        rel = normalize_path(shard["path"])
        resp = fetch_bytes(
            cdn_urls(repo, commit, rel, self_hosted),
            http_fn=http_fn,
            expected_sha256=shard["sha256"],
            expected_size=shard["size"],
            timeout=timeout,
        )
        staged.append((rel, resp))

    # 全部分片校验通过才落盘；manifest 最后写，避免本地版本领先于分片。
    for rel, resp in staged:
        atomic_write_bytes(shard_path(rel, root, source_root), resp["body"])
        report["shards"].append({
            "path": rel,
            "url": resp["url"],
            "sha256": resp["sha256"],
            "size": resp["size"],
        })
    atomic_write_bytes(manifest_local, remote_resp["body"])
    report["status"] = "updated"
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="按 commit SHA 取数并与本地 manifest 比对")
    parser.add_argument("--repo", required=True, help="公开仓库 owner/name")
    parser.add_argument("--commit", required=True, help="40 位 commit SHA")
    parser.add_argument("--root", default=".", help="站点输出根目录")
    add_source_root_arg(parser)
    parser.add_argument("--self-hosted", default=None, help="可选自建源 https 基址")
    parser.add_argument("--network", action="store_true", help="允许真实网络；默认零网络")
    parser.add_argument("--check", action="store_true", help="只比对 manifest，不取分片不写盘")
    parser.add_argument("--manifest-sha256", default=None, help="可选：远端 manifest 期望摘要")
    parser.add_argument("--timeout", type=float, default=DEFAULT_TIMEOUT)
    args = parser.parse_args(argv)
    try:
        report = sync(
            args.root, args.repo, args.commit,
            http_fn=default_http_get if args.network else None,
            self_hosted=args.self_hosted,
            timeout=args.timeout,
            check_only=args.check,
            manifest_sha256=args.manifest_sha256,
            source_root=source_root_from_args(args, Path(args.root).resolve()),
        )
    except FetchError as exc:
        print(f"[fetch] 失败：{exc}", file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
