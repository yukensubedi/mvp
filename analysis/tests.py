import json
from unittest.mock import AsyncMock, patch

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse

from accounts.models import Role

from .models import VideoAnalysisLog
from .services.clients import AnalysisError, AnalysisTruncatedError, GeminiAIClient
from .services.metadata import VideoMetadata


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
        metadata = VideoMetadata(
            url="https://example.com/video",
            platform="youtube",
            title="Sample Clip",
            author="Creator",
            description="A quick description of the video",
        )
        self.metadata_patcher = patch(
            "analysis.views.fetch_video_metadata",
            new=AsyncMock(return_value=metadata),
        )
        self.metadata_patcher.start()
        self.addCleanup(self.metadata_patcher.stop)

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
        self.assertContains(response, "Video input")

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
        self.assertContains(response, "Analyze")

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
        self.assertTrue(log.raw_response)

    def test_api_analyze_returns_payload(self) -> None:
        self._login()
        payload = {
            "platform": "tiktok",
            "url": "https://www.tiktok.com/@creator/video/123",
            "objectives": "Boost watch time",
        }
        response = self.client.post(reverse("analysis:api_analyze"), data=payload)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["ok"])
        self.assertIn("payload", data)
        self.assertIn("metadata", data["payload"]["result"])
        self.assertEqual(VideoAnalysisLog.objects.count(), 1)

    def test_api_chat_handles_follow_up(self) -> None:
        self._login()
        payload = {
            "platform": "youtube",
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "objectives": "Improve retention",
        }
        self.client.post(reverse("analysis:api_analyze"), data=payload)
        message_payload = {
            "platform": payload["platform"],
            "url": payload["url"],
            "objectives": payload["objectives"],
            "history": [],
            "message": "What hook should we test next?",
            "analysis": {
                "highlights": ["Hook lands within 3 seconds"],
                "recommendations": ["Test a pinned CTA in the description"],
                "confidence": 0.82,
            },
        }
        response = self.client.post(
            reverse("analysis:api_chat"),
            data=json.dumps(message_payload),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["ok"])
        self.assertTrue(data["response"])


class GeminiClientParsingTests(TestCase):
    def setUp(self) -> None:
        self.client_instance = GeminiAIClient.__new__(GeminiAIClient)

    def test_parse_response_returns_structured_lists(self) -> None:
        class _SuccessResponse:
            def __init__(self) -> None:
                self._text = json.dumps(
                    {
                        "highlights": [
                            {
                                "insight": "Title leans into Creator energy",
                                "evidence": "Hook references 'Creator' within 3 seconds",
                                "metric": "Retention +18% vs baseline",
                            }
                        ],
                        "recommendations": [
                            {
                                "action": "Clarify CTA at 0:12",
                                "rationale": "Viewers drop once the sponsor slate appears",
                                "expected_outcome": "Lift tap-through by 12%",
                            },
                            {
                                "action": "Tighten pacing between beats",
                                "rationale": "Dead air between jokes",
                                "expected_outcome": "Reduce exits mid-video",
                            },
                        ],
                        "experiments": [
                            {
                                "hypothesis": "Adding burned-in captions improves clarity",
                                "metric_to_watch": "Average watch time",
                            }
                        ],
                        "confidence": 0.58,
                    }
                )
                self.candidates = []

            @property
            def text(self) -> str:
                return self._text

        response = _SuccessResponse()
        result = self.client_instance._parse_response(response)  # type: ignore[arg-type]

        self.assertEqual(
            result.highlights,
            [
                "Title leans into Creator energy (Evidence: Hook references 'Creator' within 3 seconds; Metric: Retention +18% vs baseline)"
            ],
        )
        self.assertEqual(
            result.recommendations,
            [
                "Clarify CTA at 0:12 (Reason: Viewers drop once the sponsor slate appears; Outcome: Lift tap-through by 12%)",
                "Tighten pacing between beats (Reason: Dead air between jokes; Outcome: Reduce exits mid-video)",
                "Adding burned-in captions improves clarity (Metric to watch: Average watch time)",
            ],
        )
        self.assertAlmostEqual(result.confidence or 0, 0.58, places=2)
        self.assertEqual(result.raw_response, response.text)

    def test_parse_response_raises_helpful_message_for_safety_block(self) -> None:
        class _Rating:
            def __init__(self) -> None:
                self.blocked = True
                self.category = "VIOLENCE"

        class _PromptFeedback:
            def __init__(self) -> None:
                self.block_reason = "SAFETY"
                self.safety_ratings = [_Rating()]

        class _Candidate:
            def __init__(self) -> None:
                self.finish_reason = 2
                self.content = type("Content", (), {"parts": []})()

        class _FailureResponse:
            def __init__(self) -> None:
                self.prompt_feedback = _PromptFeedback()
                self.candidates = [_Candidate()]

            @property
            def text(self) -> str:
                raise ValueError("Invalid operation: finish reason is 2")

        response = _FailureResponse()

        with self.assertRaises(AnalysisError) as exc:
            self.client_instance._parse_response(response)  # type: ignore[arg-type]

        self.assertIn("blocked the request", str(exc.exception))
        self.assertIn("Flagged categories", str(exc.exception))

    def test_parse_response_handles_truncated_finish_reason(self) -> None:
        class _Candidate:
            def __init__(self) -> None:
                self.finish_reason = 3
                self.content = type("Content", (), {"parts": []})()

        class _Response:
            def __init__(self) -> None:
                self.candidates = [_Candidate()]

        response = _Response()

        with self.assertRaises(AnalysisTruncatedError) as exc:
            self.client_instance._parse_response(response)  # type: ignore[arg-type]

        self.assertIn("maximum response length", str(exc.exception))

    def test_format_takeaways_converts_json_payload(self) -> None:
        payload = {
            "takeaways": [
                {
                    "idea": "Lead with creator's 3-word hook",
                    "why_it_matters": "Keeps autoplay viewers from skipping",
                    "next_step": "Storyboard two alt hooks by tomorrow",
                },
                "Consider pitching the B-roll loop",
            ]
        }

        formatted = self.client_instance._format_takeaways(json.dumps(payload))

        self.assertIn("• Lead with creator's 3-word hook", formatted)
        self.assertIn("Why: Keeps autoplay viewers from skipping", formatted)
        self.assertIn("Next: Storyboard two alt hooks by tomorrow", formatted)
        self.assertIn("Consider pitching the B-roll loop", formatted)

    def test_format_takeaways_handles_answer_payload(self) -> None:
        payload = {
            "answer": "The video introduces the product through a fast-paced creator voiceover and trending b-roll.",
            "supporting_points": [
                {
                    "insight": "Hook references the product by name within 2 seconds",
                    "metric": "Retention holds +12% vs channel baseline",
                }
            ],
            "next_steps": [
                {
                    "action": "Test an on-screen CTA by 0:08",
                    "why": "Viewers start to drop after the pricing reveal",
                }
            ],
        }

        formatted = self.client_instance._format_takeaways(json.dumps(payload))

        self.assertIn("The video introduces the product", formatted)
        self.assertIn("Insight:", formatted)
        self.assertIn("Action:", formatted)

    def test_follow_up_prompt_uses_metadata_and_direct_answer_guidance(self) -> None:
        metadata = VideoMetadata(
            url="https://youtu.be/example",
            platform="youtube",
            title="Creator Studio Tour",
            author="Fluints",
            description="A behind-the-scenes walkthrough of our editing process.",
        )
        raw_payload = {
            "highlights": [
                {
                    "insight": "Title references creator brand",
                    "metric": "Retention +18%",
                }
            ],
            "recommendations": [
                {
                    "action": "Layer B-roll over hook",
                    "expected_outcome": "Lift completion",
                }
            ],
            "video_summary": "Showcases the creator's workspace and production workflow.",
        }
        prompt = self.client_instance._build_follow_up_prompt(
            platform="youtube",
            url="https://youtu.be/example",
            objectives="Grow subscribers",
            conversation=[{"role": "user", "content": "Tell me more"}],
            message="What is this video about?",
            metadata=metadata,
            analysis={
                "highlights": ["Workspace reveal resonates with fans"],
                "raw_response": json.dumps(raw_payload),
            },
        )

        self.assertIn("Video context:", prompt)
        self.assertIn("Video summary:", prompt)
        self.assertIn("User question: What is this video about?", prompt)
        self.assertIn("Respond with JSON using the keys `answer`, `supporting_points`, and `next_steps`.", prompt)
        self.assertIn("If the information is unknown", prompt)
