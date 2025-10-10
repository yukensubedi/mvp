"""Service classes that wrap AI analysis providers."""
from __future__ import annotations

import abc
import asyncio
import json
import re
from dataclasses import dataclass
from typing import Any, Sequence

import httpx

try:
    import google.generativeai as genai
except ModuleNotFoundError:  # pragma: no cover - optional dependency for non-Gemini use
    genai = None

from .metadata import VideoMetadata


class AnalysisError(RuntimeError):
    """Raised when an analysis request fails."""


class AnalysisTruncatedError(AnalysisError):
    """Raised when Gemini truncates the response because of token limits."""

    def __init__(self, message: str, *, finish_reason: str | None = None) -> None:
        super().__init__(message)
        self.finish_reason = finish_reason


@dataclass
class AnalysisResult:
    """Structured representation of an AI analysis response."""

    highlights: list[str]
    recommendations: list[str]
    confidence: float | None = None
    raw_response: str | None = None
    metadata: VideoMetadata | None = None


class BaseAIClient(abc.ABC):
    """Abstract base class for AI provider clients."""

    timeout_seconds: int = 30

    def __init__(self, api_key: str | None) -> None:
        self.api_key = api_key

    @abc.abstractmethod
    async def analyze(
        self,
        *,
        platform: str,
        url: str,
        objectives: str,
        metadata: VideoMetadata | None = None,
    ) -> AnalysisResult:
        """Submit the video for analysis and return structured insights."""

    async def follow_up(
        self,
        *,
        platform: str,
        url: str,
        objectives: str,
        conversation: Sequence[dict[str, str]],
        message: str,
        metadata: VideoMetadata | None = None,
    ) -> str:
        """Handle conversational follow-up prompts for a video analysis."""

        raise AnalysisError("This provider does not support conversational follow-ups.")

    async def _post(self, endpoint: str, payload: dict[str, Any]) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
            response = await client.post(endpoint, json=payload, headers=headers)
            if response.is_error:
                raise AnalysisError(f"API error {response.status_code}: {response.text}")
            return response.json()


class MockAIClient(BaseAIClient):
    """Fallback client used in development when real APIs are not configured."""

    async def analyze(
        self,
        *,
        platform: str,
        url: str,
        objectives: str,
        metadata: VideoMetadata | None = None,
    ) -> AnalysisResult:  # noqa: D401
        platform_readable = platform.capitalize()
        objectives = objectives or "Drive engagement and conversions"
        highlights = [
            f"{platform_readable} hook is strong in the first 5 seconds.",
            "Call-to-action appears but could be more explicit.",
        ]
        recommendations = [
            "Introduce clearer storytelling beats at 15s and 30s marks.",
            "Experiment with A/B testing thumbnails tailored to your target audience.",
            f"Align copywriting with objective: {objectives}.",
        ]
        if metadata and metadata.title:
            highlights[0] = (
                f"{platform_readable} video '{metadata.title}' opens with a solid hook."
            )
        metadata_payload = metadata.to_payload() if metadata else None
        raw_payload = json.dumps(
            {
                "highlights": highlights,
                "recommendations": recommendations,
                "confidence": 0.82,
                "metadata": metadata_payload,
            },
            ensure_ascii=False,
        )

        return AnalysisResult(
            highlights=highlights,
            recommendations=recommendations,
            confidence=0.82,
            raw_response=raw_payload,
            metadata=metadata,
        )

    async def follow_up(
        self,
        *,
        platform: str,
        url: str,
        objectives: str,
        conversation: Sequence[dict[str, str]],
        message: str,
        metadata: VideoMetadata | None = None,
    ) -> str:  # noqa: D401
        del url  # Mock response does not use URL context.
        context_hint = objectives or "general performance improvements"
        latest_exchange = conversation[-1]["content"] if conversation else ""
        metadata_hint = f" '{metadata.title}'" if metadata and metadata.title else ""
        return (
            f"On {platform.capitalize()}, keep iterating on hooks and clarity. "
            f"Focus on {context_hint}{metadata_hint}. In response to '{message}', "
            f"double down on high-signal experiments. {latest_exchange}".strip()
        )


class GeminiAIClient(BaseAIClient):
    """Client that calls Google's Gemini models for production analysis."""

    default_model: str = "gemini-2.5-flash"
    default_max_output_tokens: int = 4096
    default_follow_up_tokens: int = 1024
    max_retry_attempts: int = 2
    retry_token_multiplier: float = 1.75
    max_supported_tokens: int = 8192

    def __init__(
        self,
        api_key: str | None,
        *,
        model_name: str | None = None,
        max_output_tokens: int | None = None,
        follow_up_max_output_tokens: int | None = None,
    ) -> None:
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
        raw_analysis_tokens = max_output_tokens or self.default_max_output_tokens
        raw_follow_up_tokens = (
            follow_up_max_output_tokens or self.default_follow_up_tokens
        )
        self.max_output_tokens = max(
            256, min(int(raw_analysis_tokens), self.max_supported_tokens)
        )
        self.follow_up_max_output_tokens = max(
            128, min(int(raw_follow_up_tokens), self.max_supported_tokens)
        )
        self._model = genai.GenerativeModel(
            model_name=self.model_name,
            system_instruction=system_instruction,
        )

    async def analyze(
        self,
        *,
        platform: str,
        url: str,
        objectives: str,
        metadata: VideoMetadata | None = None,
    ) -> AnalysisResult:  # noqa: D401
        prompt = self._build_prompt(
            platform=platform,
            url=url,
            objectives=objectives,
            metadata=metadata,
        )
        attempt = 0
        max_tokens = self.max_output_tokens

        while True:
            try:
                response = await asyncio.to_thread(
                    self._model.generate_content,
                    prompt,
                    generation_config={
                        "temperature": 0.25,
                        "top_p": 0.9,
                        "top_k": 32,
                        "max_output_tokens": max_tokens,
                    },
                )
            except Exception as exc:  # noqa: BLE001
                raise AnalysisError(f"Gemini request failed: {exc}") from exc

            try:
                return self._parse_response(response, metadata=metadata)
            except AnalysisTruncatedError:
                attempt += 1
                if attempt > self.max_retry_attempts or max_tokens >= self.max_supported_tokens:
                    raise
                new_max_tokens = int(max_tokens * self.retry_token_multiplier)
                if new_max_tokens <= max_tokens:
                    raise
                max_tokens = min(new_max_tokens, self.max_supported_tokens)
                continue

    async def follow_up(
        self,
        *,
        platform: str,
        url: str,
        objectives: str,
        conversation: Sequence[dict[str, str]],
        message: str,
        metadata: VideoMetadata | None = None,
    ) -> str:
        prompt = self._build_follow_up_prompt(
            platform=platform,
            url=url,
            objectives=objectives,
            conversation=conversation,
            message=message,
            metadata=metadata,
        )
        attempt = 0
        max_tokens = self.follow_up_max_output_tokens

        while True:
            try:
                response = await asyncio.to_thread(
                    self._model.generate_content,
                    prompt,
                    generation_config={
                        "temperature": 0.2,
                        "top_p": 0.9,
                        "top_k": 32,
                        "max_output_tokens": max_tokens,
                    },
                )
            except Exception as exc:  # noqa: BLE001
                raise AnalysisError(f"Gemini follow-up failed: {exc}") from exc

            try:
                return self._extract_text_blob(response)
            except AnalysisTruncatedError:
                attempt += 1
                if attempt > self.max_retry_attempts or max_tokens >= self.max_supported_tokens:
                    raise
                new_max_tokens = int(max_tokens * self.retry_token_multiplier)
                if new_max_tokens <= max_tokens:
                    raise
                max_tokens = min(new_max_tokens, self.max_supported_tokens)
                continue

    def _build_prompt(
        self,
        *,
        platform: str,
        url: str,
        objectives: str,
        metadata: VideoMetadata | None,
    ) -> str:
        objectives_text = objectives.strip() or "Grow overall engagement and conversions."
        platform_name = platform.capitalize()
        metadata_fragment = metadata.to_prompt_fragment() if metadata else ""
        context = [
            "You are assisting a marketing team that needs quick, high-signal feedback for a short-form video.",
            "Keep your response focused and skimmable.",
            f"Platform: {platform_name}",
            f"Video URL: {url}",
        ]
        if metadata_fragment:
            context.append("Video context:")
            context.append(metadata_fragment)
        context.append(f"Primary objectives: {objectives_text}")
        instructions = (
            "Return plain text using the following structure and nothing else:\n"
            "Highlights:\n"
            "- Two short bullets capturing what works well.\n"
            "Improvements:\n"
            "- Three short bullets that call out the most valuable changes.\n"
            "Quick wins:\n"
            "- Two bullets focused on fast experiments or tweaks.\n"
            "Confidence: 0.xx (a float between 0 and 1).\n"
            "Avoid marketing speak, keep bullets under 15 words, and do not wrap the output in markdown code blocks."
        )
        return "\n".join(context) + "\n\n" + instructions

    def _parse_response(
        self,
        response: Any,
        *,
        metadata: VideoMetadata | None = None,
    ) -> AnalysisResult:
        content = self._extract_text_blob(response)
        structured = self._extract_structured_response(content)

        return AnalysisResult(
            highlights=structured["highlights"],
            recommendations=structured["recommendations"],
            confidence=structured["confidence"],
            raw_response=content,
            metadata=metadata,
        )

    def _extract_text_blob(self, response: Any) -> str:
        value_error: Exception | None = None
        content: str | None = None

        try:
            text_value = getattr(response, "text")
        except AttributeError:
            text_value = None
        except ValueError as exc:  # Gemini raises when no parts are returned.
            value_error = exc
            text_value = None
        else:
            if isinstance(text_value, str):
                content = text_value

        candidates = getattr(response, "candidates", []) or []
        first_candidate = candidates[0] if candidates else None
        finish_reason = self._normalize_finish_reason(
            getattr(first_candidate, "finish_reason", None) if first_candidate else None
        )

        if not content and first_candidate:
            candidate_content = getattr(first_candidate, "content", None)
            parts = getattr(candidate_content, "parts", []) if candidate_content else []
            for part in parts:
                part_text = getattr(part, "text", None)
                if part_text:
                    content = part_text
                    break

        if not content:
            message = self._format_empty_response_message(
                response,
                finish_reason=finish_reason,
                first_candidate=first_candidate,
                original_error=value_error,
            )
            if finish_reason == "MAX_TOKENS":
                raise AnalysisTruncatedError(message, finish_reason=finish_reason)
            raise AnalysisError(message)

        content = content.strip()
        if content.startswith("```"):
            content = content.strip("`\n ")

        return content

    def _extract_structured_response(self, content: str) -> dict[str, Any]:
        """Derive highlight/recommendation lists from Gemini's plain text output."""

        highlights: list[str] = []
        improvements: list[str] = []
        quick_wins: list[str] = []
        confidence: float | None = None
        current_section: str | None = None

        def _normalise_entry(value: str) -> str:
            cleaned = value.lstrip("-• ").strip()
            return cleaned

        for raw_line in content.splitlines():
            line = raw_line.strip()
            if not line:
                continue

            header = line.rstrip(":").lower()
            if header in {"highlights", "strengths"}:
                current_section = "highlights"
                continue
            if header in {"improvements", "recommendations", "opportunities"}:
                current_section = "improvements"
                continue
            if header in {"quick wins", "next steps", "quick actions", "quick experiments"}:
                current_section = "quick_wins"
                continue

            if line.lower().startswith("confidence"):
                match = re.search(r"([0-9]+(?:\.[0-9]+)?)", line)
                if match:
                    try:
                        confidence = float(match.group(1))
                        if confidence > 1:
                            confidence = min(confidence / 100, 1.0)
                    except ValueError:
                        confidence = None
                continue

            entry = _normalise_entry(line)
            if not entry:
                continue

            if current_section == "highlights":
                highlights.append(entry)
            elif current_section == "improvements":
                improvements.append(entry)
            elif current_section == "quick_wins":
                quick_wins.append(entry)

        if not (highlights or improvements or quick_wins):
            try:
                payload = json.loads(content)
            except json.JSONDecodeError:
                payload = {}
            if isinstance(payload, dict):
                highlights = [
                    str(item).strip()
                    for item in payload.get("highlights", [])
                    if str(item).strip()
                ] or highlights
                improvements = [
                    str(item).strip()
                    for item in payload.get("recommendations", [])
                    if str(item).strip()
                ] or improvements
                raw_confidence = payload.get("confidence")
                try:
                    confidence = float(raw_confidence)
                except (TypeError, ValueError):
                    pass

        recommendations = improvements + quick_wins

        return {
            "highlights": highlights,
            "recommendations": recommendations,
            "confidence": confidence,
        }

    def _build_follow_up_prompt(
        self,
        *,
        platform: str,
        url: str,
        objectives: str,
        conversation: Sequence[dict[str, str]],
        message: str,
        metadata: VideoMetadata | None,
    ) -> str:
        objectives_text = objectives.strip() or "Drive higher engagement and conversions."
        header = [
            "You are continuing a strategy session about a short-form video.",
            f"Platform: {platform.capitalize()}",
            f"Video URL: {url}",
            f"Primary objectives: {objectives_text}",
            "Respond in 3 short bullets with crisp, actionable insights.",
            "If context exists, reference it directly and avoid repeating the obvious.",
        ]

        metadata_fragment = metadata.to_prompt_fragment() if metadata else ""
        if metadata_fragment:
            header.append("Video context:")
            header.append(metadata_fragment)

        if conversation:
            header.append("Context from earlier messages:")
            for exchange in conversation[-6:]:
                role = exchange.get("role", "user").lower()
                speaker = "Analyst" if role in {"assistant", "analyst"} else "User"
                content = exchange.get("content", "").strip()
                if content:
                    header.append(f"{speaker}: {content}")

        header.append(f"User question: {message.strip()}")
        header.append(
            "Answer as a trusted growth partner. Lead with the most impactful suggestion first."
        )

        return "\n".join(header)

    def _format_empty_response_message(
        self,
        response: Any,
        *,
        finish_reason: str | None,
        first_candidate: Any | None,
        original_error: Exception | None,
    ) -> str:
        """Craft a helpful error message when Gemini returns no textual content."""

        components: list[str] = []

        if not finish_reason and first_candidate:
            finish_reason = self._normalize_finish_reason(
                getattr(first_candidate, "finish_reason", None)
            )
        if finish_reason:
            reason_message = self._describe_finish_reason(finish_reason)
            if reason_message:
                components.append(reason_message)

        prompt_feedback = getattr(response, "prompt_feedback", None)
        block_reason = self._normalize_finish_reason(
            getattr(prompt_feedback, "block_reason", None) if prompt_feedback else None
        )
        if block_reason:
            components.append(
                f"Block reason: {self._humanize_label(block_reason)}."
            )

        if prompt_feedback:
            safety_ratings = getattr(prompt_feedback, "safety_ratings", None) or []
            blocked_categories: list[str] = []
            for rating in safety_ratings:
                if getattr(rating, "blocked", False):
                    category = getattr(rating, "category", None)
                    if category:
                        normalized = self._normalize_finish_reason(category)
                        blocked_categories.append(self._humanize_label(normalized or str(category)))
            if blocked_categories:
                components.append(
                    "Flagged categories: " + ", ".join(sorted(set(blocked_categories))) + "."
                )

        if not components and original_error:
            components.append(str(original_error))

        if not components:
            components.append("Gemini response was empty.")

        return " ".join(components)

    @staticmethod
    def _normalize_finish_reason(value: Any) -> str | None:
        """Normalise finish or block reason values to a comparable string."""

        if value is None:
            return None
        if hasattr(value, "name"):
            value = getattr(value, "name")
        if isinstance(value, int):
            mapping = {
                0: "FINISH_REASON_UNSPECIFIED",
                1: "STOP",
                2: "SAFETY",
                3: "MAX_TOKENS",
                4: "RECITATION",
                5: "OTHER",
            }
            return mapping.get(value, str(value))
        return str(value)

    def _describe_finish_reason(self, finish_reason: str) -> str | None:
        """Return a human-friendly message for a Gemini finish reason."""

        normalized = finish_reason.upper()
        if normalized in {"SAFETY", "BLOCK_REASON_SAFETY"}:
            return (
                "Gemini blocked the request because the content triggered its safety filters. "
                "Review the objectives or video details and try again."
            )
        if normalized in {"MAX_TOKENS"}:
            return (
                "Gemini reached its maximum response length before completing the analysis. "
                "Try shortening the input objectives and resubmit."
            )
        if normalized in {"STOP", "FINISH_REASON_UNSPECIFIED"}:
            return None
        return f"Gemini was unable to complete the request (finish reason: {self._humanize_label(finish_reason)})."

    @staticmethod
    def _humanize_label(label: str) -> str:
        """Convert underscore-separated labels to a human readable form."""

        if not label:
            return ""
        words = str(label).replace("-", "_").split("_")
        cleaned = " ".join(word for word in words if word)
        return cleaned.capitalize()
