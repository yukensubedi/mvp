"""Forms for authentication and managing user roles."""
from django import forms
from django.contrib.auth import get_user_model
from django.contrib.auth.forms import AuthenticationForm

from .models import Role

User = get_user_model()


class RoleAssignmentForm(forms.Form):
    """Allows administrators to dynamically assign roles to users."""

    user = forms.ModelChoiceField(
        queryset=User.objects.all().order_by("username"),
        help_text="Select the team member you would like to update.",
        label="Team member",
        empty_label="Select a team member…",
    )
    roles = forms.ModelMultipleChoiceField(
        queryset=Role.objects.filter(is_active=True).order_by("name"),
        required=False,
        widget=forms.CheckboxSelectMultiple,
        help_text="Toggle the access roles that should be applied to the selected user.",
        label="Roles",
    )

    def __init__(self, *args, selected_user=None, **kwargs) -> None:
        """Optionally seed the form with an existing user's role assignments."""

        super().__init__(*args, **kwargs)
        self.selected_user = selected_user
        self.fields["user"].widget.attrs.update(
            {
                "class": "form-select form-select-lg",
                "data-role-user-select": "true",
            }
        )
        self.fields["roles"].widget.attrs.update({"class": "form-check-input"})

        if not self.is_bound and selected_user is not None:
            self.fields["user"].initial = selected_user.pk
            self.fields["roles"].initial = selected_user.roles.values_list("pk", flat=True)

        self.role_choices = []
        queryset = list(self.fields["roles"].queryset)
        bound_roles = self["roles"]
        for index, choice in enumerate(bound_roles):
            if index >= len(queryset):
                continue
            role = queryset[index]
            self.role_choices.append((role, choice))

    def save(self) -> User:
        user = self.cleaned_data["user"]
        roles = self.cleaned_data["roles"]
        user.roles.set(roles)
        return user


class StyledAuthenticationForm(AuthenticationForm):
    """Authentication form with modern styling helpers for templates."""

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.fields["username"].widget.attrs.update(
            {
                "class": "form-control",
                "placeholder": "you@example.com",
                "autocomplete": "username",
            }
        )
        self.fields["password"].widget.attrs.update(
            {
                "class": "form-control",
                "placeholder": "••••••••",
                "autocomplete": "current-password",
            }
        )
