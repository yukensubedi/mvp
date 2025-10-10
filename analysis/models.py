"""Database models for the analysis app."""
from django.db import models


class VideoAnalysisLog(models.Model):
    """Stores a history of analysis requests for auditability."""

    PLATFORM_CHOICES = [
        ("youtube", "YouTube"),
        ("tiktok", "TikTok"),
        ("instagram", "Instagram"),
    ]

    platform = models.CharField(max_length=20, choices=PLATFORM_CHOICES)
    url = models.URLField()
    objectives = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    highlights = models.JSONField(default=list)
    recommendations = models.JSONField(default=list)
    confidence = models.FloatField(default=0.0)
    raw_response = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.get_platform_display()} - {self.url}"
