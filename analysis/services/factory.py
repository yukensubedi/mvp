"""Factories for resolving the AI client implementation."""
from __future__ import annotations

from django.conf import settings

from .clients import BaseAIClient, MockAIClient


def get_ai_client() -> BaseAIClient:
    """Return the configured AI client instance.

    In production you can swap this factory to return provider-specific
    implementations based on environment configuration.
    """

    api_key = getattr(settings, "AI_PROVIDER_API_KEY", None)
    return MockAIClient(api_key=api_key)
