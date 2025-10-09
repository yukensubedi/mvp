"""Service classes that wrap AI analysis providers."""
from __future__ import annotations

import abc
from dataclasses import dataclass
from typing import Any

import httpx


class AnalysisError(RuntimeError):
    """Raised when an analysis request fails."""


@dataclass
class AnalysisResult:
    """Structured representation of an AI analysis response."""

    highlights: list[str]
    recommendations: list[str]
    confidence: float


class BaseAIClient(abc.ABC):
    """Abstract base class for AI provider clients."""

    timeout_seconds: int = 30

    def __init__(self, api_key: str | None) -> None:
        self.api_key = api_key

    @abc.abstractmethod
    async def analyze(self, *, platform: str, url: str, objectives: str) -> AnalysisResult:
        """Submit the video for analysis and return structured insights."""

    async def _post(self, endpoint: str, payload: dict[str, Any]) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
            response = await client.post(endpoint, json=payload, headers=headers)
            if response.is_error:
                raise AnalysisError(f"API error {response.status_code}: {response.text}")
            return response.json()


class MockAIClient(BaseAIClient):
    """Fallback client used in development when real APIs are not configured."""

    async def analyze(self, *, platform: str, url: str, objectives: str) -> AnalysisResult:  # noqa: D401
        del url  # Unused in mocked flow.
        platform_readable = platform.capitalize()
        objectives = objectives or "Drive engagement and conversions"
        return AnalysisResult(
            highlights=[
                f"{platform_readable} hook is strong in the first 5 seconds.",
                "Call-to-action appears but could be more explicit.",
            ],
            recommendations=[
                "Introduce clearer storytelling beats at 15s and 30s marks.",
                "Experiment with A/B testing thumbnails tailored to your target audience.",
                f"Align copywriting with objective: {objectives}.",
            ],
            confidence=0.82,
        )
