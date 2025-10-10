"""Views for managing accounts and role assignments."""
from __future__ import annotations

from django.contrib import messages
from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.contrib.auth.views import LoginView
from django.core.exceptions import PermissionDenied
from django.shortcuts import redirect, render

from .forms import RoleAssignmentForm, StyledAuthenticationForm

User = get_user_model()


@login_required
def manage_roles(request):
    """Allow privileged users to dynamically assign roles."""

    if not (request.user.is_staff or request.user.is_superuser):
        raise PermissionDenied("Only administrators can manage roles.")

    form = RoleAssignmentForm(request.POST or None)

    if request.method == "POST" and form.is_valid():
        user = form.save()
        messages.success(
            request,
            f"Roles updated for {user.get_full_name() or user.username}.",
        )
        return redirect("accounts:manage_roles")

    assignments = User.objects.all().prefetch_related("roles").order_by("username")
    return render(
        request,
        "accounts/manage_roles.html",
        {
            "form": form,
            "assignments": assignments,
        },
    )


class StyledLoginView(LoginView):
    """Login view that applies the styled authentication form."""

    form_class = StyledAuthenticationForm
    template_name = "accounts/login.html"
