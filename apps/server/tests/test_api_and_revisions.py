"""Integration tests for FastAPI endpoints, optimistic locking, autosave merge, and restore."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from arceda_server.api.app import create_app
from arceda_server.domain.ports import RequestContext
from arceda_server.infra.config import Settings

REPO_ROOT = Path(__file__).resolve().parents[3]


def _make_client(tmp_path: Path, autosave_max: int = 20) -> TestClient:
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'test.db'}",
        storage_dir=tmp_path / "storage",
        plugins_dirs=[REPO_ROOT / "plugins"],
        auth_mode="none",
        autosave_merge_window_sec=300,
        autosave_max_count=autosave_max,
    )
    app = create_app(settings)
    return TestClient(app)


def test_health_ready_and_plugins(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        assert client.get("/health").json() == {"status": "ok"}
        r_ready = client.get("/ready")
        assert r_ready.status_code == 200
        assert r_ready.json()["database"] is True

        plugins = client.get("/api/v1/plugins").json()
        assert any(p["id"] == "arceda.example-noop" and p["status"] == "loaded" for p in plugins)


def test_project_document_crud_optimistic_lock_and_restore(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:
        prj = client.post(
            "/api/v1/projects",
            json={"name": "Amplifier", "description": "BJT CE amp"},
        )
        assert prj.status_code == 201
        project_id = prj.json()["id"]

        doc_resp = client.post(
            f"/api/v1/projects/{project_id}/documents",
            json={"kind": "schematic", "name": "main"},
        )
        assert doc_resp.status_code == 201
        doc = doc_resp.json()
        doc_id = doc["id"]
        assert doc["revision"] == 1

        # Apply command -> checkpoint rev 2
        cmd_resp = client.post(
            f"/api/v1/documents/{doc_id}/commands",
            json={
                "baseRevision": 1,
                "kind": "checkpoint",
                "message": "Add wire",
                "command": {
                    "op": "add_wire",
                    "sheetId": "sheet-1",
                    "wire": {
                        "id": "w-1",
                        "points": [{"x": 0, "y": 0}, {"x": 10, "y": 0}],
                    },
                },
            },
        )
        assert cmd_resp.status_code == 200
        doc_r2 = cmd_resp.json()
        assert doc_r2["revision"] == 2
        assert len(doc_r2["content"]["sheets"][0]["wires"]) == 1

        # Stale baseRevision -> 409 Conflict
        stale = client.patch(
            f"/api/v1/documents/{doc_id}",
            json={"baseRevision": 1, "content": doc_r2["content"], "kind": "autosave"},
        )
        assert stale.status_code == 409

        # Future schemaVersion -> 422
        bad_schema = dict(doc_r2["content"], schemaVersion=99)
        bad_resp = client.patch(
            f"/api/v1/documents/{doc_id}",
            json={"baseRevision": 2, "content": bad_schema, "kind": "autosave"},
        )
        assert bad_resp.status_code == 422

        # Two consecutive autosaves within 5 min by same actor/source -> merged in place!
        a1 = client.patch(
            f"/api/v1/documents/{doc_id}",
            json={"baseRevision": 2, "content": doc_r2["content"], "kind": "autosave"},
        )
        assert a1.status_code == 200 and a1.json()["revision"] == 3

        a2 = client.patch(
            f"/api/v1/documents/{doc_id}",
            json={"baseRevision": 3, "content": doc_r2["content"], "kind": "autosave"},
        )
        assert a2.status_code == 200 and a2.json()["revision"] == 4

        revs = client.get(f"/api/v1/documents/{doc_id}/revisions").json()
        # Revisions: r4 (merged autosave), r2 (checkpoint), r1 (initial checkpoint)
        assert [r["revision"] for r in revs] == [4, 2, 1]
        assert revs[0]["kind"] == "autosave"

        # Simulate MCP source edit interrupting autosave -> must NOT merge with web autosave
        container = client.app.state.container  # type: ignore[attr-defined]
        mcp_ctx = RequestContext(actor_id="local-owner", owner_id="local-owner", source="mcp")
        container.documents.save_document(
            document_id=doc_id,
            base_revision=4,
            content=doc_r2["content"],
            ctx=mcp_ctx,
            kind="autosave",
            message="MCP edit",
        )
        revs_after_mcp = client.get(f"/api/v1/documents/{doc_id}/revisions").json()
        assert [r["revision"] for r in revs_after_mcp] == [5, 4, 2, 1]
        assert revs_after_mcp[0]["source"] == "mcp"

        # Restore back to initial revision 1 -> creates new checkpoint rev 6 with 0 wires
        restored = client.post(
            f"/api/v1/documents/{doc_id}/revisions/1/restore",
            json={"baseRevision": 5, "message": "Rollback MCP change"},
        )
        assert restored.status_code == 200
        r6 = restored.json()
        assert r6["revision"] == 6
        assert len(r6["content"]["sheets"][0]["wires"]) == 0


def test_project_board(tmp_path: Path) -> None:
    with _make_client(tmp_path) as client:

        def project() -> str:
            pid = client.post("/api/v1/projects", json={"name": "RC"}).json()["id"]
            return f"/api/v1/projects/{pid}/documents"

        url = project()
        sid = client.post(url, json={"name": "RC"}).json()["id"]
        content = dict(
            kind="pcb",
            schemaVersion=1,
            schematicId=sid,
            signature="rc",
            width=72,
            height=60,
            positions=[dict(x=10, y=10)],
            traces=[],
        )
        body = dict(kind="pcb", name="Board", content=content)
        assert client.post(project(), json=body).is_error
        assert client.post(url, json=body).status_code == 201
        assert client.post(url, json=body).status_code == 409
        path = "/api/v1/documents/pcb_" + sid
        patch = dict(baseRevision=1, content=content, kind="checkpoint")
        content["vias"] = [dict(x=81, y=4, group=0)]
        assert client.patch(path, json=patch).is_error
        content["vias"] = [dict(x=40, y=4, group=0)]
        content["traces"] = [[0, 1, "bad"]]
        assert client.patch(path, json=patch).is_error
        content["traces"] = [[0, 1, "B.Cu"]]
        content["width"] = 80
        assert client.patch(path, json=patch).json()["revision"] == 2
        assert client.patch(path, json=patch).status_code == 409
        assert client.get(path).json()["content"] == content
