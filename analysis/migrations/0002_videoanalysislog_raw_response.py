from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("analysis", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="videoanalysislog",
            name="raw_response",
            field=models.TextField(blank=True),
        ),
    ]
