from django.test import Client, TestCase
from django.urls import reverse

from .models import VideoAnalysisLog


class DashboardViewTests(TestCase):
    def setUp(self) -> None:
        self.client = Client()

    def test_dashboard_get(self) -> None:
        response = self.client.get(reverse("analysis:dashboard"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Analyze a Video")

    def test_dashboard_post_invalid(self) -> None:
        response = self.client.post(reverse("analysis:dashboard"), data={})
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Run Analysis")

    def test_dashboard_creates_log_on_success(self) -> None:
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
