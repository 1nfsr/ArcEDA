"""Sandboxed subprocess runner for external EDA toolchains (argv-only, sanitized env, RLIMIT)."""

from __future__ import annotations

import contextlib
import os
import resource
import shutil
import signal
import subprocess
import sys
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from ..plugins.contracts import EngineInputFile, EngineRunSpec

WHITELISTED_EXECUTABLES: frozenset[str] = frozenset({"ngspice", "verilator", "yosys", "kicad-cli"})


@dataclass(frozen=True, slots=True)
class SandboxLimits:
    timeout_sec: int = 60
    max_timeout_sec: int = 300
    memory_mb: int = 512
    cpu_sec: int = 60
    max_output_bytes: int = 200 * 1024 * 1024  # 200MB waveform cap


@dataclass(frozen=True, slots=True)
class SandboxRunResult:
    returncode: int
    stdout: str
    stderr: str
    timed_out: bool
    engine_version: str


def resolve_whitelisted_binary(executable: str) -> str:
    if executable not in WHITELISTED_EXECUTABLES:
        raise PermissionError(f"Executable '{executable}' is not in the sandbox whitelist.")
    resolved = shutil.which(executable)
    if resolved is None:
        raise FileNotFoundError(f"Tool '{executable}' is not installed on PATH.")
    return resolved


def detect_engine_version(executable: str) -> str:
    try:
        binary = resolve_whitelisted_binary(executable)
        proc = subprocess.run(
            [binary, "--version"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
            env={"PATH": os.environ.get("PATH", "/usr/bin:/bin")},
        )
        for line in (proc.stdout + "\n" + proc.stderr).splitlines():
            stripped = line.strip()
            if executable in stripped.lower():
                return stripped.lstrip("* ").strip()[:64]
    except Exception:
        pass
    return f"{executable}-unknown"


def _build_preexec(limits: SandboxLimits) -> Callable[[], None]:
    def _apply_rlimits() -> None:
        # Enforce CPU & file size limits on all POSIX platforms; enforce RLIMIT_AS on Linux.
        cpu_limit = max(1, min(limits.cpu_sec, limits.max_timeout_sec))
        with contextlib.suppress(ValueError, OSError):
            resource.setrlimit(resource.RLIMIT_CPU, (cpu_limit, cpu_limit))
        with contextlib.suppress(ValueError, OSError):
            resource.setrlimit(
                resource.RLIMIT_FSIZE, (limits.max_output_bytes, limits.max_output_bytes)
            )
        if sys.platform.startswith("linux"):
            mem_bytes = limits.memory_mb * 1024 * 1024
            with contextlib.suppress(ValueError, OSError):
                resource.setrlimit(resource.RLIMIT_AS, (mem_bytes, mem_bytes))

    return _apply_rlimits


def run_in_sandbox(
    spec_factory: object,
    input_files: list[EngineInputFile],
    limits: SandboxLimits | None = None,
    post_run: object = None,
) -> tuple[SandboxRunResult, object]:
    """Execute a whitelisted tool inside an isolated temp directory with stripped credentials."""
    lim = limits or SandboxLimits()
    with tempfile.TemporaryDirectory(prefix="arceda_sim_") as tmp:
        workdir = Path(tmp)
        for item in input_files:
            target = (workdir / item.filename).resolve()
            if not target.is_relative_to(workdir.resolve()):
                raise PermissionError(f"Input file escapes sandbox workdir: {item.filename}")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(item.content, encoding="utf-8")

        spec: EngineRunSpec = spec_factory(workdir, min(lim.timeout_sec, lim.max_timeout_sec))  # type: ignore[operator]
        binary = resolve_whitelisted_binary(spec.executable)
        version = detect_engine_version(spec.executable)

        # Strip ALL secrets (REDIS_URL, DATABASE_URL, S3 keys, ARCEDA_SESSION_SECRET, etc.)
        sanitized_env = {
            "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
            "HOME": str(workdir),
            "TMPDIR": str(workdir),
            "LC_ALL": "C",
        }

        timeout = max(1, min(spec.timeout_sec, lim.max_timeout_sec))
        proc = subprocess.Popen(
            [binary, *spec.argv],
            cwd=str(workdir),
            env=sanitized_env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            start_new_session=True,
            preexec_fn=_build_preexec(lim),
        )
        timed_out = False
        try:
            stdout, stderr = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
            with contextlib.suppress(ProcessLookupError):
                os.killpg(proc.pid, signal.SIGKILL)
            stdout, stderr = proc.communicate()

        result = SandboxRunResult(
            returncode=proc.returncode if proc.returncode is not None else -9,
            stdout=stdout,
            stderr=stderr,
            timed_out=timed_out,
            engine_version=version,
        )
        parsed = None
        if post_run is not None and not timed_out and result.returncode == 0:
            parsed = post_run(workdir, version)  # type: ignore[operator]
        return result, parsed
