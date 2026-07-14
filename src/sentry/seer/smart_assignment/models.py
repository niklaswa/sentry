"""Wire types for the smart_assignment feature, in sync with Seer's
seer.automation.features.smart_assignment.models.

Covers the request payload (Sentry -> Seer). The result artifact (Seer -> Sentry)
is defined alongside the delivery handler that consumes it.
"""

from __future__ import annotations

from pydantic import BaseModel


class _Base(BaseModel):
    class Config:
        extra = "ignore"


# Request payload (Sentry -> Seer): the `payload` block of the feature run.


class SmartAssignmentPayload(_Base):
    group_id: int
    project_slug: str | None = None
