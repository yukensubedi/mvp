"""Views for handling the video analysis workflow."""
from __future__ import annotations

import asyncio
import logging

from django.conf import settings
from django.contrib import messages
from django.db.models import Avg, Count
from django.http import HttpRequest, HttpResponse
from django.shortcuts import render

from accounts.decorators import role_required

from .forms import VideoAnalysisForm
from .models import VideoAnalysisLog
from .services.factory import get_ai_client

logger = logging.getLogger(__name__)


async def _run_analysis(form: VideoAnalysisForm) -> dict[str, object]:
    client = get_ai_client()
    result = await client.analyze(
        platform=form.cleaned_data["platform"],
        url=form.cleaned_data["url"],
        objectives=form.cleaned_data.get("objectives", ""),
    )
    return {
        "highlights": result.highlights,
        "recommendations": result.recommendations,
        "confidence": result.confidence,
        "raw_response": result.raw_response,
    }


@role_required("analyst")
def dashboard(request: HttpRequest) -> HttpResponse:
    """Render the main dashboard for submitting videos to the AI analysis pipeline."""

    context: dict[str, object] = {
        "form": VideoAnalysisForm(),
        "recent_logs": VideoAnalysisLog.objects.all()[:5],
        "result": None,
        "metrics": _build_metrics(),
        "provider_label": _resolve_provider_label(),
    }

    if request.method == "POST":
        form = VideoAnalysisForm(request.POST)
        context["form"] = form
        if form.is_valid():
            try:
                analysis_result = asyncio.run(_run_analysis(form))
            except Exception as exc:  # noqa: BLE001
                logger.exception("Analysis failed")
                messages.error(request, f"Analysis failed: {exc}")
            else:
                VideoAnalysisLog.objects.create(
                    platform=form.cleaned_data["platform"],
                    url=form.cleaned_data["url"],
                    objectives=form.cleaned_data.get("objectives", ""),
                    highlights=analysis_result["highlights"],
                    recommendations=analysis_result["recommendations"],
                    confidence=analysis_result["confidence"] or 0.0,
                    raw_response=analysis_result.get("raw_response", "") or "",
                )
                analysis_result["platform"] = form.cleaned_data["platform"]
                context.update({
                    "result": analysis_result,
                    "recent_logs": VideoAnalysisLog.objects.all()[:5],
                    "metrics": _build_metrics(),
                    "provider_label": _resolve_provider_label(),
                })
                messages.success(request, "Analysis completed successfully.")
    return render(request, "analysis/dashboard.html", context)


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


def _resolve_provider_label() -> str:
    provider = getattr(settings, "AI_PROVIDER", "auto").lower()
    has_gemini = bool(getattr(settings, "GEMINI_API_KEY", None))

    if provider == "gemini" or (provider == "auto" and has_gemini):
        return "Gemini"
    return "Strategy Sandbox"
