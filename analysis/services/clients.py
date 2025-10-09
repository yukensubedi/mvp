"""Service classes that wrap AI analysis providers."""
from __future__ import annotations

import abc
import asyncio
import json
from dataclasses import dataclass
from typing import Any

import httpx

try:
    import google.generativeai as genai
except ModuleNotFoundError:  # pragma: no cover - optional dependency for non-Gemini use
    genai = None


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


class GeminiAIClient(BaseAIClient):
    """Client that calls Google's Gemini models for production analysis."""

    default_model: str = "gemini-1.5-flash"

    def __init__(self, api_key: str | None, *, model_name: str | None = None) -> None:
        if genai is None:
            raise AnalysisError(
                "google-generativeai must be installed to use the Gemini provider.",
            )
        if not api_key:
            raise AnalysisError("A GEMINI_API_KEY value is required for the Gemini provider.")

        super().__init__(api_key=api_key)
        genai.configure(api_key=api_key)
        system_instruction = (
            "You are an expert short-form video growth strategist. Provide actionable, data-driven "
            "recommendations that improve watch-through rates, retention, and conversions."
        )
        self.model_name = model_name or self.default_model
        self._model = genai.GenerativeModel(
            model_name=self.model_name,
            system_instruction=system_instruction,
        )

    async def analyze(self, *, platform: str, url: str, objectives: str) -> AnalysisResult:  # noqa: D401
        prompt = self._build_prompt(platform=platform, url=url, objectives=objectives)

        try:
            response = await asyncio.to_thread(
                self._model.generate_content,
                prompt,
                generation_config={
                    "temperature": 0.25,
                    "top_p": 0.9,
                    "top_k": 32,
                    "max_output_tokens": 1024,
                },
            )
        except Exception as exc:  # noqa: BLE001
            raise AnalysisError(f"Gemini request failed: {exc}") from exc

        return self._parse_response(response)

    def _build_prompt(self, *, platform: str, url: str, objectives: str) -> str:
        objectives_text = objectives.strip() or "Grow overall engagement and conversions."
        platform_name = platform.capitalize()
        return (
            "Analyze the following short-form marketing video and craft insights that a creator "
            "can act on immediately.\n"
            f"Platform: {platform_name}\n"
            f"Video URL: {url}\n"
            f"Primary objectives: {objectives_text}\n\n"
            "Respond strictly as a JSON object with keys `highlights`, `recommendations`, and "
            "`confidence`. \n"
            "- `highlights` should be an array of the two most compelling strengths of the video.\n"
            "- `recommendations` should be an array of three concise experiments or changes that "
            "could improve performance.\n"
            "- `confidence` should be a float between 0 and 1 representing how confident you are "
            "in the assessment.\n"
            "Do not include code fences or any additional commentary."
        )

    def _parse_response(self, response: Any) -> AnalysisResult:
        content = getattr(response, "text", None)
        if not content:
            candidates = getattr(response, "candidates", [])
            if candidates:
                first_candidate = candidates[0]
                candidate_content = getattr(first_candidate, "content", None)
                parts = getattr(candidate_content, "parts", []) if candidate_content else []
                if parts:
                    content = getattr(parts[0], "text", None)

        if not content:
            raise AnalysisError("Gemini response was empty.")

        content = content.strip()
        if content.startswith("```"):
            content = content.strip("`\n ")

        try:
            payload = json.loads(content)
        except json.JSONDecodeError as exc:
            raise AnalysisError("Gemini response could not be parsed as JSON.") from exc

        highlights = [str(item) for item in payload.get("highlights", [])][:4]
        recommendations = [str(item) for item in payload.get("recommendations", [])][:5]

        try:
            confidence = float(payload.get("confidence", 0.7))
        except (TypeError, ValueError):
            confidence = 0.7

        confidence = max(0.0, min(confidence, 1.0))

        if not highlights:
            highlights = ["The opening hook effectively captures attention."]
        if not recommendations:
            recommendations = ["Test a stronger call-to-action in the closing moments."]

        return AnalysisResult(
            highlights=highlights,
            recommendations=recommendations,
            confidence=confidence,
        )
