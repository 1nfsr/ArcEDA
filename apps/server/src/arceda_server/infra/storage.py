"""Local filesystem implementation of StoragePort (S3/MinIO driver added in Phase 1b)."""

from __future__ import annotations

from pathlib import Path


class LocalFilesystemStorage:
    def __init__(self, root_dir: Path) -> None:
        self._root = root_dir.resolve()
        self._root.mkdir(parents=True, exist_ok=True)

    def _safe_path(self, key: str) -> Path:
        candidate = (self._root / key.lstrip("/")).resolve()
        if not candidate.is_relative_to(self._root):
            raise ValueError(f"Storage key escapes root directory: {key}")
        return candidate

    def put_bytes(self, key: str, data: bytes) -> str:
        path = self._safe_path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return key

    def get_bytes(self, key: str) -> bytes:
        return self._safe_path(key).read_bytes()

    def exists(self, key: str) -> bool:
        return self._safe_path(key).is_file()

    def delete(self, key: str) -> None:
        path = self._safe_path(key)
        if path.is_file():
            path.unlink()
