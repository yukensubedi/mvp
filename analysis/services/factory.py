"""Factories for resolving the AI client implementation."""
from __future__ import annotations

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

from .clients import BaseAIClient, GeminiAIClient, MockAIClient


def get_ai_client() -> BaseAIClient:
    """Return the configured AI client instance based on environment settings."""

    provider = getattr(settings, "AI_PROVIDER", "auto").lower()
    gemini_api_key = getattr(settings, "GEMINI_API_KEY", None)
    gemini_model = getattr(settings, "GEMINI_MODEL", None)

    should_use_gemini = provider in {"gemini", "auto"} and gemini_api_key
    if provider == "gemini" and not gemini_api_key:
        raise ImproperlyConfigured("GEMINI_API_KEY must be configured when AI_PROVIDER=gemini.")

    if should_use_gemini:
        return GeminiAIClient(api_key=gemini_api_key, model_name=gemini_model)

    return MockAIClient(api_key=None)
