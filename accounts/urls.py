"""URL routes for account management."""
from django.urls import path

from . import views

app_name = "accounts"

urlpatterns = [
    path("roles/", views.manage_roles, name="manage_roles"),
]
