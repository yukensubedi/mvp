"""Forms for the analysis app."""
from django import forms


class VideoAnalysisForm(forms.Form):
    PLATFORM_CHOICES = (
        ("youtube", "YouTube"),
        ("tiktok", "TikTok"),
        ("instagram", "Instagram"),
    )

    platform = forms.ChoiceField(choices=PLATFORM_CHOICES, label="Platform")
    url = forms.URLField(label="Video URL", help_text="Provide the full URL to the video.")
    objectives = forms.CharField(
        label="Content Objectives",
        widget=forms.Textarea(attrs={"rows": 3}),
        required=False,
        help_text="Describe what success looks like for this video.",
    )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        for name, field in self.fields.items():
            existing_classes = field.widget.attrs.get("class", "")
            css_class = "form-select" if name == "platform" else "form-control"
            field.widget.attrs["class"] = (existing_classes + f" {css_class}").strip()
        self.fields["url"].widget.attrs.setdefault(
            "placeholder",
            "https://www.youtube.com/watch?v=example",
        )
        self.fields["objectives"].widget.attrs.setdefault(
            "placeholder",
            "Increase watch time, lift conversions, reinforce brand story...",
        )
