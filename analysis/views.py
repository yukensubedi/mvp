"""Views for handling the video analysis workflow."""
from __future__ import annotations

import asyncio
import json
import logging

from django.conf import settings
from django.contrib import messages
from django.db.models import Avg, Count
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.shortcuts import render
from django.views.decorators.http import require_POST

from accounts.decorators import role_required

from .forms import VideoAnalysisForm
from .models import VideoAnalysisLog
from .services.clients import AnalysisError
from .services.factory import get_ai_client
from .services.metadata import fetch_video_metadata

logger = logging.getLogger(__name__)


async def _run_analysis(form: VideoAnalysisForm) -> dict[str, object]:
    client = get_ai_client()
    metadata = None
    try:
        metadata = await fetch_video_metadata(form.cleaned_data["url"])
    except Exception:  # noqa: BLE001 - metadata failures should not block analysis
        metadata = None
    result = await client.analyze(
        platform=form.cleaned_data["platform"],
        url=form.cleaned_data["url"],
        objectives=form.cleaned_data.get("objectives", ""),
        metadata=metadata,
    )
    return {
        "highlights": result.highlights,
        "recommendations": result.recommendations,
        "confidence": result.confidence,
        "raw_response": result.raw_response,
        "metadata": result.metadata.to_payload() if result.metadata else None,
    }


@role_required("analyst")
def dashboard(request: HttpRequest) -> HttpResponse:
    """Render the main dashboard for submitting videos to the AI analysis pipeline."""

    recent_logs = VideoAnalysisLog.objects.order_by("-created_at")[:6]
    metrics = _build_metrics()
    context: dict[str, object] = {
        "form": VideoAnalysisForm(),
        "recent_logs": recent_logs,
        "result": None,
        "metrics": metrics,
        "provider_label": _resolve_provider_label(),
        "history_payload": _serialize_logs(recent_logs),
        "metrics_payload": metrics,
    }

    if request.method == "POST":
        form = VideoAnalysisForm(request.POST)
        context["form"] = form
        if form.is_valid():
            try:
                analysis_result = asyncio.run(_run_analysis(form))
            except AnalysisError as exc:
                logger.warning("Analysis failed: %s", exc)
                messages.error(request, f"Analysis failed: {exc}")
            except Exception as exc:  # noqa: BLE001
                logger.exception("Analysis failed")
                messages.error(request, "Analysis failed due to an unexpected error.")
            else:
                log = VideoAnalysisLog.objects.create(
                    platform=form.cleaned_data["platform"],
                    url=form.cleaned_data["url"],
                    objectives=form.cleaned_data.get("objectives", ""),
                    highlights=analysis_result["highlights"],
                    recommendations=analysis_result["recommendations"],
                    confidence=analysis_result["confidence"] or 0.0,
                    raw_response=analysis_result.get("raw_response", "") or "",
                )
                analysis_result["platform"] = form.cleaned_data["platform"]
                analysis_result["url"] = form.cleaned_data["url"]
                analysis_result["objectives"] = form.cleaned_data.get("objectives", "")
                context["result"] = analysis_result
                refreshed_logs = VideoAnalysisLog.objects.order_by("-created_at")[:6]
                refreshed_metrics = _build_metrics()
                context.update({
                    "recent_logs": refreshed_logs,
                    "metrics": refreshed_metrics,
                    "provider_label": _resolve_provider_label(),
                    "history_payload": _serialize_logs(refreshed_logs),
                    "metrics_payload": refreshed_metrics,
                })
                messages.success(request, "Analysis completed successfully.")
    return render(request, "analysis/dashboard.html", context)


@role_required("analyst")
@require_POST
def run_analysis_api(request: HttpRequest) -> JsonResponse:
    """Process an analysis request for the canvas interface."""

    form = VideoAnalysisForm(request.POST or None)
    if not form.is_bound:
        form = VideoAnalysisForm(data=request.POST)

    if not form.is_valid():
        return JsonResponse({"ok": False, "errors": form.errors}, status=422)

    try:
        analysis_result = asyncio.run(_run_analysis(form))
    except AnalysisError as exc:
        logger.warning("Analysis failed: %s", exc)
        return JsonResponse({"ok": False, "error": str(exc)}, status=400)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Analysis failed")
        return JsonResponse({"ok": False, "error": "Unexpected server error."}, status=500)

    analysis_result["platform"] = form.cleaned_data["platform"]
    analysis_result["objectives"] = form.cleaned_data.get("objectives", "")
    analysis_result["url"] = form.cleaned_data["url"]

    log = VideoAnalysisLog.objects.create(
        platform=form.cleaned_data["platform"],
        url=form.cleaned_data["url"],
        objectives=form.cleaned_data.get("objectives", ""),
        highlights=analysis_result["highlights"],
        recommendations=analysis_result["recommendations"],
        confidence=analysis_result["confidence"] or 0.0,
        raw_response=analysis_result.get("raw_response", "") or "",
    )

    payload = {
        "platform": form.cleaned_data["platform"],
        "url": form.cleaned_data["url"],
        "objectives": form.cleaned_data.get("objectives", ""),
        "result": analysis_result,
        "log": {
            "id": log.pk,
            "platform": log.platform,
            "platform_display": log.get_platform_display(),
            "url": log.url,
            "confidence": log.confidence,
            "created_at": log.created_at.isoformat(),
        },
        "metrics": _build_metrics(),
    }

    return JsonResponse({"ok": True, "payload": payload})


@role_required("analyst")
@require_POST
def run_follow_up_api(request: HttpRequest) -> JsonResponse:
    """Handle conversational follow-ups about a previously analysed video."""

    try:
        data = json.loads(request.body or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"ok": False, "error": "Invalid JSON payload."}, status=400)

    message = (data.get("message") or "").strip()
    if not message:
        return JsonResponse({"ok": False, "error": "A follow-up question is required."}, status=400)

    form = VideoAnalysisForm(data)
    if not form.is_valid():
        return JsonResponse({"ok": False, "errors": form.errors}, status=422)

    history = data.get("history") or []
    if not isinstance(history, list):
        history = []

    analysis = data.get("analysis") if isinstance(data, dict) else None
    if not isinstance(analysis, dict):
        analysis = None

    try:
        response_text = asyncio.run(
            _run_follow_up(
                form,
                history=history,
                message=message,
                analysis=analysis,
            )
        )
    except AnalysisError as exc:
        logger.warning("Follow-up failed: %s", exc)
        return JsonResponse({"ok": False, "error": str(exc)}, status=400)
    except Exception as exc:  # noqa: BLE001
        logger.exception("Follow-up failed")
        return JsonResponse({"ok": False, "error": "Unexpected server error."}, status=500)

    return JsonResponse({"ok": True, "response": response_text})


def _build_metrics() -> dict[str, object]:
    queryset = VideoAnalysisLog.objects.all()
    total = queryset.count()
    averages = queryset.aggregate(avg_confidence=Avg("confidence"))
    avg_confidence = round(float(averages.get("avg_confidence") or 0.0), 2)

    platform_counts = list(
        queryset.values("platform").annotate(total=Count("id")).order_by("-total")
    )
    if platform_counts:
        top_platform = platform_counts[0]["platform"]
        top_platform_display = dict(VideoAnalysisLog.PLATFORM_CHOICES).get(top_platform, "—")
        platform_summary = {
            "label": top_platform_display,
            "count": platform_counts[0]["total"],
        }
    else:
        platform_summary = {"label": "Not enough data", "count": 0}

    return {
        "total_runs": total,
        "avg_confidence": avg_confidence,
        "top_platform": platform_summary,
    }


def _serialize_logs(logs) -> list[dict[str, object]]:
    serialized: list[dict[str, object]] = []
    for log in logs:
        serialized.append(
            {
                "url": log.url,
                "platform": log.get_platform_display(),
                "confidence": round(float(log.confidence or 0.0), 2),
                "created_at": log.created_at.isoformat(),
            }
        )
    return serialized


async def _run_follow_up(
    form: VideoAnalysisForm,
    *,
    history: list[dict[str, str]],
    message: str,
    analysis: dict[str, object] | None,
) -> str:
    client = get_ai_client()
    objectives = form.cleaned_data.get("objectives", "")
    metadata = None
    try:
        metadata = await fetch_video_metadata(form.cleaned_data["url"])
    except Exception:  # noqa: BLE001 - conversational context should continue without metadata
        metadata = None
    conversation = [
        {
            "role": entry.get("role", "user"),
            "content": entry.get("content", ""),
        }
        for entry in history
        if entry.get("content")
    ]
    return await client.follow_up(
        platform=form.cleaned_data["platform"],
        url=form.cleaned_data["url"],
        objectives=objectives,
        conversation=conversation,
        message=message,
        metadata=metadata,
        analysis=analysis,
    )


def _resolve_provider_label() -> str:
    provider = getattr(settings, "AI_PROVIDER", "auto").lower()
    has_gemini = bool(getattr(settings, "GEMINI_API_KEY", None))

    if provider == "gemini" or (provider == "auto" and has_gemini):
        return "Gemini"
    return "Strategy Sandbox"
