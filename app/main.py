"""Application entrypoint."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from .config import settings
from .database import Base, engine, session_scope
from .models import Role
from .routers import auth, roles, users

logger = logging.getLogger(__name__)


def create_default_roles() -> None:
    with session_scope() as session:
        for role_name, description in (
            ("admin", "Administrator with elevated privileges"),
            ("user", "Default authenticated user"),
        ):
            if (
                session.query(Role)
                .filter(Role.name == role_name)
                .one_or_none()
                is None
            ):
                session.add(Role(name=role_name, description=description))


@asynccontextmanager
def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    create_default_roles()
    yield


app = FastAPI(title=settings.project_name, lifespan=lifespan)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(roles.router)


@app.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    return {"status": "ok", "environment": settings.environment or "unknown"}
