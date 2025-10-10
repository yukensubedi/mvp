#!/usr/bin/env python3
"""Utility script to create an administrator user."""
from __future__ import annotations

import getpass

from app.database import Base, engine, session_scope
from app.models import Role, User
from app.security import get_password_hash


def main() -> None:
    Base.metadata.create_all(bind=engine)

    with session_scope() as session:
        admin_role = (
            session.query(Role).filter(Role.name == "admin").one_or_none()
            or Role(name="admin", description="Administrator")
        )
        if admin_role.id is None:
            session.add(admin_role)
            session.flush()

        email = input("Admin email: ").strip().lower()
        password = getpass.getpass("Admin password: ")

        existing = session.query(User).filter(User.email == email).one_or_none()
        if existing:
            if admin_role not in existing.roles:
                existing.roles.append(admin_role)
                session.add(existing)
            print("User already exists; ensured admin role is assigned.")
            return

        user = User(email=email, hashed_password=get_password_hash(password))
        user.roles.append(admin_role)
        session.add(user)
        print("Administrator account created successfully.")


if __name__ == "__main__":
    main()
