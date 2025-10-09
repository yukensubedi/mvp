# VidInsights

VidInsights is a production-ready Django project that orchestrates AI-powered insights for short-form video platforms such as YouTube, TikTok, and Instagram. It features a responsive dashboard powered by Django templates, Celery-based background processing, and clean environment-driven configuration suitable for containerized deployments.

## Features

- 🔐 Environment-first configuration with `django-environ` and secure production defaults
- 🧠 Pluggable AI client service layer with a development mock client
- ⚙️ Celery + Redis task queue scaffold for asynchronous analysis
- 📊 Dashboard with submission form, recent analysis history, and structured insights
- 🧪 pytest + Django test suite scaffolding
- 🐳 Docker-ready with Gunicorn entrypoint for production servers

## Getting Started

### Prerequisites

- Python 3.11+
- Redis (local or hosted)
- Optional: Docker & Docker Compose

### Local Setup

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements/dev.txt
cp .env.example .env
python manage.py migrate --settings=config.settings.dev
python manage.py runserver --settings=config.settings.dev
```

Visit <http://localhost:8000> to access the dashboard.

### Celery Worker

In a separate terminal:

```bash
celery -A config.celery.app worker -l info
```

### Running Tests

```bash
pytest
```

## Deployment

1. Configure environment variables for production (see `.env.example`).
2. Run database migrations using `python manage.py migrate --settings=config.settings.prod`.
3. Launch the application using Gunicorn: `gunicorn config.wsgi:application`.
4. Start a Celery worker: `celery -A config.celery.app worker -l info`.

### Docker

Use the provided Dockerfile and compose file for a full-stack deployment:

```bash
docker-compose up --build
```

The web service will be available at <http://localhost:8000>.

## Extending AI Integrations

- Implement provider-specific clients inside `analysis/services/clients.py` inheriting from `BaseAIClient`.
- Update dependency lists with the SDK for the chosen provider.
- Wire the client via settings/environment variables, replacing the mock implementation used for development.

## License

This project is provided as-is for demonstration purposes.
