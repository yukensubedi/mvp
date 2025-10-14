"""Custom user and role models supporting role-based access control."""
from __future__ import annotations

from django.contrib.auth.models import AbstractUser
from django.db import models
from django.utils.text import slugify


class Role(models.Model):
    """Represents a permission grouping that can be dynamically assigned to users."""

    name = models.CharField(max_length=150, unique=True)
    slug = models.SlugField(max_length=150, unique=True)
    description = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:  # pragma: no cover - human readable repr
        return self.name

    def save(self, *args, **kwargs) -> None:
        if not self.slug:
            self.slug = slugify(self.name)
        super().save(*args, **kwargs)


class User(AbstractUser):
    """Custom user model that supports attaching one or more roles."""

    roles = models.ManyToManyField(Role, blank=True, related_name="users")

    def assign_role(self, role: Role, *, clear_existing: bool = False) -> None:
        """Assign a role to the user, optionally clearing existing assignments."""

        if clear_existing:
            self.roles.set([role])
        else:
            self.roles.add(role)

    def remove_role(self, role: Role) -> None:
        self.roles.remove(role)

    def has_role(self, role_slug: str) -> bool:
        return self.roles.filter(slug=role_slug, is_active=True).exists()
