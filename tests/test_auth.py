from __future__ import annotations

from fastapi.testclient import TestClient


def test_register_and_login(client: TestClient):
    response = client.post(
        "/auth/register",
        json={"email": "user@example.com", "password": "StrongPass123"},
    )
    assert response.status_code == 201
    data = response.json()
    assert data["email"] == "user@example.com"
    assert any(role["name"] == "user" for role in data["roles"])

    token_response = client.post(
        "/auth/token",
        data={"username": "user@example.com", "password": "StrongPass123"},
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert token_response.status_code == 200
    token_data = token_response.json()
    assert token_data["token_type"] == "bearer"
    assert "access_token" in token_data


def test_role_assignment_flow(client: TestClient):
    login_response = client.post(
        "/auth/token",
        data={"username": "admin@example.com", "password": "AdminPass123"},
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert login_response.status_code == 200
    admin_token = login_response.json()["access_token"]

    new_role_response = client.post(
        "/roles/",
        json={"name": "manager", "description": "Manager role"},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert new_role_response.status_code == 201

    user_response = client.post(
        "/auth/register",
        json={"email": "manager@example.com", "password": "ManagerPass123"},
    )
    assert user_response.status_code == 201
    user_id = user_response.json()["id"]

    assign_response = client.post(
        f"/users/{user_id}/roles",
        json={"role_name": "manager"},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert assign_response.status_code == 200
    assigned_user = assign_response.json()
    assert any(role["name"] == "manager" for role in assigned_user["roles"])
