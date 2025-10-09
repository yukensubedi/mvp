"""URL configuration for the analysis app."""
from django.urls import path

from . import views

app_name = "analysis"

urlpatterns = [
    path("", views.dashboard, name="dashboard"),
]
