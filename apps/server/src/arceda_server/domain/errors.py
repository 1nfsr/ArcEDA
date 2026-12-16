"""Domain-level error hierarchy."""


class DomainError(Exception):
    """Base error for domain rules."""


class NotFoundError(DomainError):
    """Requested resource does not exist or is soft-deleted."""


class ConflictError(DomainError):
    """Optimistic concurrency revision mismatch or uniqueness violation."""


class ValidationError(DomainError):
    """Invalid input or unsupported document schema version."""


class CommandError(DomainError):
    """Atomic document command execution error."""


class UnauthorizedError(DomainError):
    """Authentication or authorization failure."""
