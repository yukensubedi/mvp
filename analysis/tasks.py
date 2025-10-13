"""Celery tasks for the analysis app."""
from __future__ import annotations

import asyncio
import logging
from typing import Any

from celery import shared_task

from .services.clients import AnalysisResult
from .services.factory import get_ai_client

logger = logging.getLogger(__name__)


@shared_task(bind=True)
def analyze_video(self, payload: dict[str, Any]) -> dict[str, Any]:
    """Run a video analysis asynchronously using the configured AI client."""

    logger.info("Starting video analysis", extra={"payload": payload, "task_id": self.request.id})

    # In production you would inject the proper AI client based on settings.
    client = get_ai_client()

    result: AnalysisResult = asyncio.run(
        client.analyze(
            platform=payload["platform"],
            url=payload["url"],
            objectives=payload.get("objectives", ""),
        )
    )

    response = {
        "highlights": result.highlights,
        "recommendations": result.recommendations,
        "confidence": result.confidence,
        "raw_response": result.raw_response,
    }

    logger.info("Finished video analysis", extra={"result": response, "task_id": self.request.id})
    return response
