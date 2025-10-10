"""URL configuration for the analysis app."""
from django.urls import path

from . import views

app_name = "analysis"

urlpatterns = [
    path("", views.dashboard, name="dashboard"),
    path("api/analyze/", views.run_analysis_api, name="api_analyze"),
    path("api/chat/", views.run_follow_up_api, name="api_chat"),
]
