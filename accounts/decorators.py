"""Reusable decorators for account-related authorization checks."""
from __future__ import annotations

from functools import wraps

from django.contrib.auth import REDIRECT_FIELD_NAME
from django.contrib.auth.decorators import login_required
from django.core.exceptions import PermissionDenied


def role_required(*role_slugs: str, redirect_field_name: str = REDIRECT_FIELD_NAME):
    """Ensure the authenticated user has one of the required roles.

    Superusers bypass the role checks.
    """

    def decorator(view_func):
        @login_required(redirect_field_name=redirect_field_name)
        @wraps(view_func)
        def _wrapped_view(request, *args, **kwargs):
            user = request.user
            if user.is_superuser:
                return view_func(request, *args, **kwargs)

            if user.roles.filter(slug__in=role_slugs, is_active=True).exists():
                return view_func(request, *args, **kwargs)

            raise PermissionDenied("You do not have permission to access this resource.")

        return _wrapped_view

    return decorator
