"""Admin registrations for analysis models."""
from django.contrib import admin

from .models import VideoAnalysisLog


@admin.register(VideoAnalysisLog)
class VideoAnalysisLogAdmin(admin.ModelAdmin):
    list_display = ("platform", "url", "confidence", "created_at")
    list_filter = ("platform", "created_at")
    search_fields = ("url", "objectives")
