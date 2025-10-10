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
        help_text="Select the user you would like to update.",
        label="User",
    )
    roles = forms.ModelMultipleChoiceField(
        queryset=Role.objects.filter(is_active=True).order_by("name"),
        required=False,
        widget=forms.CheckboxSelectMultiple,
        help_text="Choose one or more roles to assign to the user.",
        label="Roles",
    )

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self.fields["user"].widget.attrs.update({"class": "form-select"})
        self.fields["roles"].widget.attrs.update({"class": "form-check-input"})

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
