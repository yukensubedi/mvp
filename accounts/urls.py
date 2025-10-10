"""URL routes for account management."""
from django.urls import path

from . import views

app_name = "accounts"

urlpatterns = [
    path("login/", views.StyledLoginView.as_view(), name="login"),
    path("roles/", views.manage_roles, name="manage_roles"),
]
