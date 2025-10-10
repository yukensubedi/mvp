"""Role management endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..deps import require_roles

router = APIRouter(prefix="/roles", tags=["roles"])


@router.get("/", response_model=list[schemas.RoleRead])
def list_roles(db: Session = Depends(get_db)):
    return db.query(models.Role).order_by(models.Role.name).all()


@router.post("/", response_model=schemas.RoleRead, status_code=status.HTTP_201_CREATED)
def create_role(
    role_in: schemas.RoleCreate,
    db: Session = Depends(get_db),
    _: models.User = Depends(require_roles("admin")),
):
    existing = db.query(models.Role).filter(models.Role.name == role_in.name).first()
    if existing:
        raise HTTPException(status_code=400, detail="Role already exists")
    role = models.Role(name=role_in.name, description=role_in.description)
    db.add(role)
    db.commit()
    db.refresh(role)
    return role
