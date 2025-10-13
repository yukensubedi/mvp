"""Views for managing accounts and role assignments."""
from __future__ import annotations

from django.contrib import messages
from django.contrib.auth import get_user_model
from django.contrib.auth.decorators import login_required
from django.contrib.auth.views import LoginView
from django.core.exceptions import PermissionDenied
from django.shortcuts import redirect, render
from django.urls import reverse

from .forms import RoleAssignmentForm, StyledAuthenticationForm

User = get_user_model()


@login_required
def manage_roles(request):
    """Allow privileged users to dynamically assign roles."""

    if not (request.user.is_staff or request.user.is_superuser):
        raise PermissionDenied("Only administrators can manage roles.")

    selected_user = None

    if request.method == "POST":
        form = RoleAssignmentForm(request.POST)
        if form.is_valid():
            user = form.save()
            messages.success(
                request,
                f"Roles updated for {user.get_full_name() or user.username}.",
            )
            redirect_url = f"{reverse('accounts:manage_roles')}?user={user.pk}"
            return redirect(redirect_url)

        user_id = form.data.get("user")
        if user_id:
            selected_user = User.objects.filter(pk=user_id).prefetch_related("roles").first()
    else:
        user_id = request.GET.get("user")
        if user_id:
            selected_user = User.objects.filter(pk=user_id).prefetch_related("roles").first()
        form = RoleAssignmentForm(selected_user=selected_user)

    if request.method == "POST" and not form.is_valid():
        form = RoleAssignmentForm(request.POST, selected_user=selected_user)
    assignments = User.objects.all().prefetch_related("roles").order_by("username")
    available_roles = form.fields["roles"].queryset
    return render(
        request,
        "accounts/manage_roles.html",
        {
            "form": form,
            "assignments": assignments,
            "selected_user": selected_user,
            "available_roles": available_roles,
        },
    )


class StyledLoginView(LoginView):
    """Login view that applies the styled authentication form."""

    form_class = StyledAuthenticationForm
    template_name = "accounts/login.html"
