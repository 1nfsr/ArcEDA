"""MCP Server entry skeleton (Phase 1b expands tools via arceda.mcp-core-tools plugin)."""

from __future__ import annotations

from ..application.services import DocumentService, ProjectService


class McpAdapter:
    """Thin protocol adapter delegating exclusively to application services."""

    def __init__(self, projects: ProjectService, documents: DocumentService) -> None:
        self.projects = projects
        self.documents = documents
