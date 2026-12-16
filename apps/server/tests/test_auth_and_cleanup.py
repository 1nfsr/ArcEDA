"""Tests for single_user session auth, read/write API tokens, and expired simulation cleanup."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from arceda_server.api.app import create_app
from arceda_server.infra.auth import hash_password
from arceda_server.infra.config import Settings
from arceda_server.infra.db import SimulationJobORM, utcnow

REPO_ROOT = Path(__file__).resolve().parents[3]


def test_single_user_login_logout_and_scoped_api_tokens(tmp_path: Path) -> None:
    pw_hash = hash_password("hardware-engineer-secret")
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'auth.db'}",
        storage_dir=tmp_path / "storage",
        plugins_dirs=[REPO_ROOT / "plugins"],
        auth_mode="single_user",
        single_user_owner_id="owner-1",
        single_user_password_hash=pw_hash,
        session_secret="test-session-secret-32-bytes-long",
    )
    with TestClient(create_app(settings)) as client:
        # Unauthenticated requests blocked on protected routes; /auth/me reports unauthenticated
        me0 = client.get("/api/v1/auth/me").json()
        assert me0["authMode"] == "single_user"
        assert me0["authenticated"] is False
        assert client.get("/api/v1/projects").status_code == 401

        # Wrong password rejected
        assert client.post("/api/v1/auth/login", json={"password": "wrong"}).status_code == 401

        # Correct password sets HttpOnly session cookie
        login = client.post("/api/v1/auth/login", json={"password": "hardware-engineer-secret"})
        assert login.status_code == 200
        assert login.json()["authenticated"] is True
        assert "arceda_session" in login.cookies

        # Authenticated session can create projects and mint scoped API tokens
        assert client.post("/api/v1/projects", json={"name": "SecureProject"}).status_code == 201

        read_tok_resp = client.post(
            "/api/v1/auth/tokens", json={"name": "CI Reader", "scope": "read"}
        )
        assert read_tok_resp.status_code == 201
        read_tok = read_tok_resp.json()["token"]
        read_tok_id = read_tok_resp.json()["id"]

        write_tok_resp = client.post(
            "/api/v1/auth/tokens", json={"name": "MCP Writer", "scope": "write"}
        )
        assert write_tok_resp.status_code == 201
        write_tok = write_tok_resp.json()["token"]

        # Logout clears cookie
        assert client.post("/api/v1/auth/logout").status_code == 200
        assert client.get("/api/v1/projects").status_code == 401

        # Read-only token can list projects, CANNOT create project (401)
        read_headers = {"Authorization": f"Bearer {read_tok}"}
        assert client.get("/api/v1/projects", headers=read_headers).status_code == 200
        assert (
            client.post(
                "/api/v1/projects", json={"name": "Blocked"}, headers=read_headers
            ).status_code
            == 401
        )

        # Write token can create project and revoke read token
        write_headers = {"Authorization": f"Bearer {write_tok}"}
        assert (
            client.post(
                "/api/v1/projects", json={"name": "Allowed"}, headers=write_headers
            ).status_code
            == 201
        )
        assert (
            client.delete(f"/api/v1/auth/tokens/{read_tok_id}", headers=write_headers).status_code
            == 204
        )
        # Revoked read token is rejected immediately
        assert client.get("/api/v1/projects", headers=read_headers).status_code == 401


def test_cleanup_expired_and_over_quota_simulations(tmp_path: Path) -> None:
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'cleanup.db'}",
        storage_dir=tmp_path / "storage",
        plugins_dirs=[REPO_ROOT / "plugins"],
        auth_mode="none",
    )
    with TestClient(create_app(settings)) as client:
        prj_id = client.post("/api/v1/projects", json={"name": "CleanupPrj"}).json()["id"]
        doc_id = client.post(
            f"/api/v1/projects/{prj_id}/documents",
            json={"kind": "schematic", "name": "main"},
        ).json()["id"]

        container = client.app.state.container  # type: ignore[attr-defined]
        now = utcnow()
        # Insert 4 jobs: 1 already expired + 3 active; enforce max_per_project=2 -> 2 deleted!
        with container.simulations._sims._sf() as session:
            for idx in range(4):
                job_id = f"sim_test_{idx}"
                prefix = f"simulations/{job_id}"
                container.storage.put_bytes(f"{prefix}/netlist.cir", b"* test")
                container.storage.put_bytes(f"{prefix}/waves/metadata.json", b"{}")
                session.add(
                    SimulationJobORM(
                        id=job_id,
                        project_id=prj_id,
                        document_id=doc_id,
                        engine="arceda.spice-ngspice",
                        engine_version="ngspice-47",
                        config={"analysis": {"type": "op"}},
                        status="succeeded",
                        result_ref=prefix,
                        created_at=now - timedelta(minutes=10 - idx),
                        expires_at=(now - timedelta(days=1))
                        if idx == 0
                        else (now + timedelta(days=10)),
                    )
                )
            session.commit()

        summary = container.simulations.cleanup_expired_simulations(max_per_project=2)
        assert summary["jobsDeleted"] == 2
        assert summary["filesDeleted"] == 4
        # Expired job 0 and oldest over-quota job 1 removed; newest 2 & 3 kept
        assert not container.storage.exists("simulations/sim_test_0/netlist.cir")
        assert not container.storage.exists("simulations/sim_test_1/netlist.cir")
        assert container.storage.exists("simulations/sim_test_2/netlist.cir")
        assert container.storage.exists("simulations/sim_test_3/netlist.cir")
