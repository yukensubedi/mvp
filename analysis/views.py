"""Views for handling the video analysis workflow."""
from __future__ import annotations

import asyncio
import logging

from django.contrib import messages
from django.http import HttpRequest, HttpResponse
from django.shortcuts import render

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
    }


def dashboard(request: HttpRequest) -> HttpResponse:
    """Render the main dashboard for submitting videos to the AI analysis pipeline."""

    context: dict[str, object] = {
        "form": VideoAnalysisForm(),
        "recent_logs": VideoAnalysisLog.objects.all()[:5],
        "result": None,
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
                    confidence=analysis_result["confidence"],
                )
                context.update({
                    "result": analysis_result,
                    "recent_logs": VideoAnalysisLog.objects.all()[:5],
                })
                messages.success(request, "Analysis completed successfully.")
    return render(request, "analysis/dashboard.html", context)
