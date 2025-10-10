# MVP API

This project is a production-ready FastAPI backend that provides authentication and dynamic, role-based access control (RBAC). Users can register, authenticate via OAuth2 password flow, and receive roles that determine their access to protected resources.

## Features

- OAuth2 password-based authentication with JWT access tokens
- Secure password hashing using bcrypt
- Dynamic role creation and assignment through dedicated endpoints
- Dependency-based authorization checks for protected routes
- Health check endpoint for monitoring and orchestration tooling
- Configuration via environment variables or `.env` file
- Dockerfile for containerized deployments
- Automated tests covering authentication and RBAC flows

## Getting Started

### Prerequisites

- Python 3.11+
- pip

### Installation

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Create an `.env` file to specify environment-specific settings:

```
SECRET_KEY=replace-with-a-strong-secret
DATABASE_URL=sqlite:///./app.db
ACCESS_TOKEN_EXPIRE_MINUTES=60
ENVIRONMENT=development
```

### Running the Application

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

The interactive API docs are available at `http://localhost:8000/docs`.

### Initial Superuser

To create an administrator account, run the following script after setting up the environment:

```bash
python scripts/create_superuser.py
```

You will be prompted for the email and password. The script ensures the `admin` role exists and assigns it to the new user.

### Running Tests

```bash
pytest
```

## Docker

To build and run the service using Docker:

```bash
docker build -t mvp-api .
docker run --env-file .env -p 8000:8000 mvp-api
```

## API Overview

| Endpoint | Method | Description | Auth |
|----------|--------|-------------|------|
| `/auth/register` | POST | Register a new user | None |
| `/auth/token` | POST | Obtain JWT access token | Basic (form) |
| `/users/me` | GET | Retrieve current user profile | Bearer |
| `/users/{id}/roles` | POST | Assign a role to a user | Bearer (`admin`) |
| `/roles/` | GET | List roles | Bearer |
| `/roles/` | POST | Create role dynamically | Bearer (`admin`) |

## Project Structure

```
app/
  config.py
  database.py
  deps.py
  main.py
  models.py
  routers/
    auth.py
    roles.py
    users.py
  schemas.py
  security.py
scripts/
  create_superuser.py
tests/
  conftest.py
  test_auth.py
```

## License

This project is provided as-is. Adapt it according to your organization's standards before deploying to production.
