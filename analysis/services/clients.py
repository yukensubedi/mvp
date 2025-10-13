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
        analysis: dict[str, Any] | None = None,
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
        analysis: dict[str, Any] | None = None,
    ) -> str:  # noqa: D401
        del url  # Mock response does not use URL context.
        context_hint = objectives or "general performance improvements"
        latest_exchange = conversation[-1]["content"] if conversation else ""
        metadata_hint = f" '{metadata.title}'" if metadata and metadata.title else ""
        highlight_hint = ""
        if analysis and isinstance(analysis, dict):
            highlights = analysis.get("highlights")
            if isinstance(highlights, list) and highlights:
                highlight_hint = f" Key highlight: {str(highlights[0]).strip()}"

            recommendations = analysis.get("recommendations")
            if isinstance(recommendations, list) and recommendations:
                highlight_hint += (
                    f" Suggested next move: {str(recommendations[0]).strip()}"
                )

        response = (
            f"On {platform.capitalize()}, keep iterating on hooks and clarity. "
            f"Focus on {context_hint}{metadata_hint}. In response to '{message}', "
            f"double down on high-signal experiments. {latest_exchange}"
        ).strip()
        if highlight_hint:
            response += highlight_hint
        return response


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
        analysis: dict[str, Any] | None = None,
    ) -> str:
        prompt = self._build_follow_up_prompt(
            platform=platform,
            url=url,
            objectives=objectives,
            conversation=conversation,
            message=message,
            metadata=metadata,
            analysis=analysis,
        )
        attempt = 0
        max_tokens = self.follow_up_max_output_tokens

        while True:
            try:
                response = await asyncio.to_thread(
                    self._model.generate_content,
                    prompt,
                    generation_config={
                        "temperature": 0.35,
                        "top_p": 0.9,
                        "top_k": 32,
                        "max_output_tokens": max_tokens,
                    },
                )
            except Exception as exc:  # noqa: BLE001
                raise AnalysisError(f"Gemini follow-up failed: {exc}") from exc

            try:
                content = self._extract_text_blob(response)
                return self._format_takeaways(content)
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
        objectives_clause = (
            f"Tie each insight back to the objectives: {objectives_text}" if objectives_text else ""
        )
        instructions = (
            "Reply with JSON containing keys `highlights`, `recommendations`, `experiments`, and `confidence`.\n"
            "Each `highlights` item must be an object with the fields `insight`, `evidence`, and `metric`.\n"
            "Each `recommendations` item must include `action`, `rationale`, and `expected_outcome`."
        )
        instructions += (
            " Experiments should list rapid tests with `hypothesis` and `metric_to_watch`."
            " Confidence must be a float between 0 and 1."
            " Reference the video title, creator, or niche where possible and keep text concise."
        )
        if objectives_clause:
            instructions += f" {objectives_clause}"
        instructions += " Do not include Markdown code fences or additional commentary."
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

    def _format_takeaways(self, content: str) -> str:
        """Convert Gemini JSON follow-up payloads into readable bullet points."""

        try:
            payload = json.loads(content)
        except json.JSONDecodeError:
            return content

        lines: list[str] = []

        answer = payload.get("answer")
        if isinstance(answer, str) and answer.strip():
            lines.append(answer.strip())

        def _summarise_collection(
            items: Any,
            *,
            prefix: str,
            key_order: tuple[str, ...],
        ) -> None:
            if not isinstance(items, (list, tuple)):
                return
            for entry in items:
                if isinstance(entry, str):
                    text = entry.strip()
                    if text:
                        lines.append(f"• {prefix}{text}")
                    continue
                if not isinstance(entry, dict):
                    continue
                parts: list[str] = []
                for key in key_order:
                    value = entry.get(key)
                    if value:
                        text = str(value).strip()
                        if text:
                            parts.append(text)
                if parts:
                    lines.append(f"• {prefix}{' — '.join(parts)}")

        _summarise_collection(
            payload.get("supporting_points"),
            prefix="Insight: ",
            key_order=("insight", "evidence", "metric", "source"),
        )
        _summarise_collection(
            payload.get("next_steps"),
            prefix="Action: ",
            key_order=("action", "why", "expected_outcome", "metric"),
        )

        if not lines:
            takeaways = payload.get("takeaways")
            if isinstance(takeaways, list):
                for item in takeaways:
                    if isinstance(item, dict):
                        idea = str(item.get("idea", "")).strip()
                        why = str(item.get("why_it_matters", "")).strip()
                        next_step = str(item.get("next_step", "")).strip()

                        summary_parts: list[str] = []
                        if idea:
                            summary_parts.append(idea)
                        detail_parts = []
                        if why:
                            detail_parts.append(f"Why: {why}")
                        if next_step:
                            detail_parts.append(f"Next: {next_step}")
                        if detail_parts:
                            summary_parts.append("; ".join(detail_parts))
                        if summary_parts:
                            lines.append("• " + " — ".join(summary_parts))
                    else:
                        text = str(item).strip()
                        if text:
                            lines.append(f"• {text}")

        return "\n".join(lines) if lines else content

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

            def _coerce_items(value: Any) -> list[str]:
                items: list[str] = []
                if isinstance(value, dict):
                    value = [value]
                if not isinstance(value, list):
                    return items
                for entry in value:
                    if isinstance(entry, dict):
                        primary_keys = ("insight", "action", "idea", "hypothesis")
                        primary: str | None = None
                        for key in primary_keys:
                            raw_primary = entry.get(key)
                            text = str(raw_primary).strip() if raw_primary is not None else ""
                            if text:
                                primary = text
                                break
                        secondary_parts: list[str] = []
                        for key, label in (
                            ("evidence", "Evidence"),
                            ("metric", "Metric"),
                            ("rationale", "Reason"),
                            ("expected_outcome", "Outcome"),
                            ("why_it_matters", "Why it matters"),
                            ("next_step", "Next step"),
                            ("metric_to_watch", "Metric to watch"),
                        ):
                            if key not in entry:
                                continue
                            raw_value = entry.get(key)
                            text = str(raw_value).strip() if raw_value is not None else ""
                            if text:
                                secondary_parts.append(f"{label}: {text}")
                        if primary:
                            if secondary_parts:
                                items.append(f"{primary} ({'; '.join(secondary_parts)})")
                            else:
                                items.append(primary)
                        elif secondary_parts:
                            items.append("; ".join(secondary_parts))
                    else:
                        text = str(entry).strip()
                        if text:
                            items.append(text)
                return items

            if isinstance(payload, dict):
                highlights = _coerce_items(payload.get("highlights")) or highlights
                recommendation_items = _coerce_items(payload.get("recommendations"))
                experiment_items = _coerce_items(
                    payload.get("experiments") or payload.get("quick_wins")
                )
                improvements = recommendation_items or improvements
                quick_wins = experiment_items or quick_wins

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
        analysis: dict[str, Any] | None,
    ) -> str:
        objectives_text = objectives.strip() or "Drive higher engagement and conversions."
        header = [
            "You are continuing a collaborative strategy session about a short-form video.",
            f"Platform: {platform.capitalize()}",
            f"Video URL: {url}",
            f"Primary objectives: {objectives_text}",
            "Maintain an expert yet conversational tone and answer the user's question directly, not just with generic suggestions.",
        ]

        metadata_fragment = metadata.to_prompt_fragment() if metadata else ""
        if metadata_fragment:
            header.append("Video context:")
            header.append(metadata_fragment)

        def _truncate(value: str, limit: int = 1600) -> str:
            if len(value) <= limit:
                return value
            return value[: limit - 1].rstrip() + "…"

        if analysis:
            summary_lines: list[str] = []
            highlights = analysis.get("highlights") if isinstance(analysis, dict) else None
            recommendations = analysis.get("recommendations") if isinstance(analysis, dict) else None
            confidence = analysis.get("confidence") if isinstance(analysis, dict) else None
            experiments = analysis.get("experiments") if isinstance(analysis, dict) else None
            raw_blob = analysis.get("raw_response") if isinstance(analysis, dict) else None
            raw_json: dict[str, Any] | None = None

            if isinstance(raw_blob, str) and raw_blob.strip():
                try:
                    raw_json = json.loads(raw_blob)
                except json.JSONDecodeError:
                    raw_json = None
                else:
                    if raw_json:
                        experiments = experiments or raw_json.get("experiments")
                        if not highlights:
                            highlights = raw_json.get("highlights")
                        if not recommendations:
                            recommendations = raw_json.get("recommendations")
                        if confidence is None and isinstance(raw_json.get("confidence"), (int, float)):
                            confidence = raw_json.get("confidence")  # type: ignore[assignment]

                        video_summary = raw_json.get("video_summary")
                        if isinstance(video_summary, str) and video_summary.strip():
                            summary_lines.append("Video summary: " + video_summary.strip())

                        topic_notes = raw_json.get("key_takeaways") or raw_json.get("additional_context")
                        if isinstance(topic_notes, str) and topic_notes.strip():
                            summary_lines.append("Additional context: " + topic_notes.strip())

            def _stringify(items: Any) -> list[str]:
                values: list[str] = []
                if isinstance(items, (list, tuple)):
                    for entry in items[:4]:
                        text: str | None = None
                        if isinstance(entry, dict):
                            for key in (
                                "insight",
                                "action",
                                "idea",
                                "hypothesis",
                                "summary",
                            ):
                                raw = entry.get(key)
                                if raw:
                                    text = str(raw).strip()
                                    if text:
                                        break
                            if not text:
                                text = "; ".join(
                                    str(value).strip()
                                    for value in entry.values()
                                    if str(value).strip()
                                )
                        else:
                            text = str(entry).strip()
                        if text:
                            values.append(text)
                elif isinstance(items, str):
                    value = items.strip()
                    if value:
                        values.append(value)
                return values

            highlight_lines = _stringify(highlights)
            recommendation_lines = _stringify(recommendations)
            experiment_lines = _stringify(experiments)

            if highlight_lines:
                summary_lines.append("Recent highlights: " + "; ".join(highlight_lines))
            if recommendation_lines:
                summary_lines.append("Recommended actions: " + "; ".join(recommendation_lines))
            if experiment_lines:
                summary_lines.append("Experiments in play: " + "; ".join(experiment_lines))
            if isinstance(confidence, (int, float)):
                summary_lines.append(f"Model confidence: {float(confidence):.2f}")

            if summary_lines:
                header.append("Latest AI analysis summary:")
                header.extend(summary_lines)
            elif isinstance(raw_blob, str) and raw_blob.strip() and not raw_json:
                header.append("Latest AI analysis raw response:")
                header.append(_truncate(raw_blob.strip()))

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
            "Respond with JSON using the keys `answer`, `supporting_points`, and `next_steps`."
            " `answer` must be 2-3 sentences that directly address the question, summarising the video when asked and"
            " referencing creator/title/details provided."
            " `supporting_points` should be an array referencing concrete evidence from the analysis, highlights, or metadata"
            " (include timestamps or metrics when possible)."
            " `next_steps` should list optional experiments or actions tailored to the question; use an empty array if no"
            " further action is required."
            " If the information is unknown, say so clearly before proposing how to discover it."
            " Avoid repeating prior assistant replies verbatim and keep the tone human and varied."
        )
        header.append(
            "Do not include Markdown fences or additional commentary outside the JSON payload."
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
