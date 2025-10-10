from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="VideoAnalysisLog",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("platform", models.CharField(choices=[("youtube", "YouTube"), ("tiktok", "TikTok"), ("instagram", "Instagram")], max_length=20)),
                ("url", models.URLField()),
                ("objectives", models.TextField(blank=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("highlights", models.JSONField(default=list)),
                ("recommendations", models.JSONField(default=list)),
                ("confidence", models.FloatField(default=0.0)),
            ],
            options={
                "ordering": ["-created_at"],
            },
        ),
    ]
