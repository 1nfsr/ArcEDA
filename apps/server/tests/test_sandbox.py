import pytest

from arceda_server.infra.sandbox import resolve_whitelisted_binary, run_in_sandbox
from arceda_server.plugins.contracts import EngineInputFile


def test_sandbox_rejects_unlisted_executable() -> None:
    with pytest.raises(PermissionError, match="whitelist"):
        resolve_whitelisted_binary("sh")


def test_sandbox_rejects_input_outside_workdir() -> None:
    with pytest.raises(PermissionError, match="escapes sandbox"):
        run_in_sandbox(None, [EngineInputFile(filename="../outside.cir", content="")])
