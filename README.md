# VidInsights

VidInsights is a production-ready Django project that orchestrates AI-powered insights for short-form video platforms such as YouTube, TikTok, and Instagram. It features a responsive dashboard powered by Django templates, Celery-based background processing, and clean environment-driven configuration suitable for containerized deployments.

## Features

- 🔐 Environment-first configuration with `django-environ` and secure production defaults
- 🧠 Pluggable AI client service layer with Google Gemini production integration and a development mock fallback
- 🎯 Objective-aware Gemini prompting that returns structured JSON insights and experiments for richer responses
- 📈 Automatic Gemini token scaling and configuration controls to prevent truncated responses
- ⚙️ Celery + Redis task queue scaffold for asynchronous analysis
- 📊 Interactive whiteboard dashboard for wiring inputs, Gemini insights, and live chat
- 👥 Role-based access control with dynamic assignments and secure sign-in flows
- 🧪 pytest + Django test suite scaffolding
- 🐳 Docker-ready with Gunicorn entrypoint for production servers

## Getting Started

### Prerequisites

- Python 3.11+
- Redis (local or hosted)
- Optional: Docker & Docker Compose

### 1. Create a virtual environment

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements/dev.txt
```

If you prefer `pipenv`/`poetry`, install the packages from `requirements/dev.txt` using your preferred tool.

### 2. Configure environment variables

Copy the provided example file and adjust any values (e.g., database URL, AI provider tokens) to match your environment:

```bash
cp .env.example .env
```

The development settings will read this file automatically. Key variables include:

- `AI_PROVIDER`: Set to `auto` (default) to automatically use Gemini when an API key is present or `gemini` to force the real client.
- `GEMINI_API_KEY`: Required when using the Gemini provider. Generate one from the [Google AI Studio](https://aistudio.google.com/) console.
- `GEMINI_MODEL`: Optional override for the Gemini model name (`gemini-2.5-flash` by default). Use this to pin a specific Gemini release, such as `gemini-2.5-flash`.
- `GEMINI_MAX_OUTPUT_TOKENS`: Controls how much room Gemini has to complete an analysis (default `4096`). Increase this if you see truncated responses when using larger models like Gemini 2.5 Flash.
- `GEMINI_FOLLOW_UP_MAX_OUTPUT_TOKENS`: Similar control for follow-up chat responses (default `1024`).

If no API key is supplied the platform falls back to the built-in mock client for local experimentation.

### 3. Provision Redis

The Celery worker and request workflow expect an accessible Redis instance. The quickest local option is Docker:

```bash
docker run --name vidinsights-redis -p 6379:6379 -d redis:7
```

Alternatively, point the `REDIS_URL` variable in `.env` at an existing Redis server.

### 4. Apply database migrations

```bash
python manage.py migrate --settings=config.settings.dev
```

### 5. Create an administrator account

Create your first user so you can access the dashboard and manage roles:

```bash
python manage.py createsuperuser --settings=config.settings.dev
```

After signing in, visit `/accounts/roles/` to dynamically assign roles (e.g., Analyst, Viewer) to yourself and teammates.

### 6. Start the Django development server

```bash
python manage.py runserver --settings=config.settings.dev
```

Visit <http://localhost:8000> to access the dashboard.

### 7. Start the Celery worker

Open a second terminal (with the same virtual environment activated) and run:

```bash
celery -A config.celery.app worker -l info
```

The Makefile provides shortcuts for the most common commands:

```bash
make migrate
make run
make worker
```

### Running Tests

```bash
pytest
```

## Role-based access control

- Roles are managed under **Accounts → Role Assignment** (`/accounts/roles/`) and can be updated without redeploying the app.
- The platform seeds three default roles: **Administrator**, **Analyst**, and **Viewer**. Administrators can manage accounts, analysts can run new AI evaluations, and viewers have read-only dashboards (customize these to fit your team).
- Only users with the `Analyst` role—or superusers—can execute new video analyses. Assign roles via the management screen or the Django admin (`/admin/`).

## Strategy whiteboard experience

- The dashboard now ships with a canvas-style interface inspired by visual agent builders.
- Drag the **Video input**, **Gemini analysis**, and **Conversation hub** blocks to orchestrate your workflow.
- Connect blocks to stream results in real time—linking the video node to Gemini powers the analysis block, and chaining Gemini to the conversation node unlocks contextual chat.
- Gemini chat replies now stream curated takeaways with next steps so follow-up questions stay actionable.
- The timeline panel updates automatically with each run while metrics refresh in place so analysts keep their bearings during ideation sessions.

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
- Update dependency lists with the SDK for the chosen provider and expose configuration via environment variables.
- Wire the client via the factory in `analysis/services/factory.py`, similar to how the Gemini integration is registered.

## License

This project is provided as-is for demonstration purposes.
