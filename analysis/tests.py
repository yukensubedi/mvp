from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse

from accounts.models import Role

from .models import VideoAnalysisLog


class DashboardViewTests(TestCase):
    def setUp(self) -> None:
        self.client = Client()
        user_model = get_user_model()
        self.user = user_model.objects.create_user(
            username="analyst",
            password="testpass123",
            email="analyst@example.com",
        )
        analyst_role = Role.objects.get(slug="analyst")
        self.user.roles.add(analyst_role)

    def _login(self) -> None:
        logged_in = self.client.login(username="analyst", password="testpass123")
        assert logged_in is True

    def test_dashboard_requires_authentication(self) -> None:
        response = self.client.get(reverse("analysis:dashboard"))
        self.assertEqual(response.status_code, 302)
        self.assertIn("/accounts/login/", response.url)

    def test_dashboard_get(self) -> None:
        self._login()
        response = self.client.get(reverse("analysis:dashboard"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Analyze a Video")

    def test_dashboard_requires_role_membership(self) -> None:
        user_model = get_user_model()
        viewer = user_model.objects.create_user(
            username="viewer",
            password="pass1234",
            email="viewer@example.com",
        )
        logged_in = self.client.login(username=viewer.username, password="pass1234")
        assert logged_in is True

        response = self.client.get(reverse("analysis:dashboard"))
        self.assertEqual(response.status_code, 403)

    def test_dashboard_post_invalid(self) -> None:
        self._login()
        response = self.client.post(reverse("analysis:dashboard"), data={})
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Run Analysis")

    def test_dashboard_creates_log_on_success(self) -> None:
        self._login()
        payload = {
            "platform": "youtube",
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "objectives": "Increase watch time",
        }
        response = self.client.post(reverse("analysis:dashboard"), data=payload)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(VideoAnalysisLog.objects.count(), 1)
        log = VideoAnalysisLog.objects.first()
        assert log is not None
        self.assertAlmostEqual(log.confidence, 0.82, places=2)
