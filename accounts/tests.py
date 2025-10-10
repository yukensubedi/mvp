from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse

from .forms import StyledAuthenticationForm
from .models import Role


class ManageRolesViewTests(TestCase):
    def setUp(self) -> None:
        self.client = Client()
        self.user_model = get_user_model()
        self.admin = self.user_model.objects.create_user(
            username="admin",
            password="adminpass123",
            email="admin@example.com",
            is_staff=True,
        )
        self.target_user = self.user_model.objects.create_user(
            username="member",
            password="memberpass123",
            email="member@example.com",
        )
        self.analyst_role = Role.objects.get(slug="analyst")

    def test_manage_roles_requires_login(self) -> None:
        response = self.client.get(reverse("accounts:manage_roles"))
        self.assertEqual(response.status_code, 302)
        expected_url = f"{reverse('accounts:login')}?next={reverse('accounts:manage_roles')}"
        self.assertEqual(response.url, expected_url)

    def test_manage_roles_requires_staff(self) -> None:
        self.client.login(username="member", password="memberpass123")
        response = self.client.get(reverse("accounts:manage_roles"))
        self.assertEqual(response.status_code, 403)

    def test_staff_can_assign_role(self) -> None:
        logged_in = self.client.login(username="admin", password="adminpass123")
        assert logged_in is True
        response = self.client.post(
            reverse("accounts:manage_roles"),
            data={"user": self.target_user.pk, "roles": [self.analyst_role.pk]},
            follow=True,
        )
        self.assertEqual(response.status_code, 200)
        self.target_user.refresh_from_db()
        self.assertTrue(self.target_user.roles.filter(pk=self.analyst_role.pk).exists())


class LoginViewTests(TestCase):
    def setUp(self) -> None:
        self.client = Client()

    def test_login_page_renders_with_styled_form(self) -> None:
        response = self.client.get(reverse("accounts:login"))
        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "accounts/login.html")
        self.assertIsInstance(response.context["form"], StyledAuthenticationForm)
