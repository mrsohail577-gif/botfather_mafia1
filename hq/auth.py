"""Strict single-user Firebase Authentication via Admin SDK token verification."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import firebase_admin
from firebase_admin import auth as fb_auth

from hq.config import ALLOWED_OWNER_EMAIL, load_firebase_config


@dataclass
class AuthUser:
    uid: str
    email: str
    name: str
    picture: str = ""


@dataclass
class AuthOutcome:
    authenticated: bool
    user: AuthUser | None = None
    denied: bool = False
    denied_email: str = ""
    error: str = ""


def ensure_firebase_admin() -> firebase_admin.App:
    """Initialize Firebase Admin SDK once using ADC and resolved project ID."""
    if firebase_admin._apps:
        return firebase_admin.get_app()

    cfg = load_firebase_config() or {}
    project_id = (
        cfg.get("projectId")
        or os.environ.get("GOOGLE_CLOUD_PROJECT")
        or os.environ.get("GCLOUD_PROJECT")
        or "botfather-mafia-hq-2026"
    )
    return firebase_admin.initialize_app(options={"projectId": project_id})


def verify_single_user_token(id_token: str) -> AuthOutcome:
    """Verify a Firebase ID token with Admin SDK and enforce strict 1-user ownership."""
    if not id_token or not isinstance(id_token, str):
        return AuthOutcome(authenticated=False, error="Missing authentication token.")

    try:
        ensure_firebase_admin()
        decoded: dict[str, Any] = fb_auth.verify_id_token(id_token)
    except Exception as exc:
        return AuthOutcome(authenticated=False, error=f"Token verification failed: {exc}")

    email = str(decoded.get("email") or "").strip().lower()
    email_verified = bool(decoded.get("email_verified"))
    uid = str(decoded.get("uid") or decoded.get("sub") or "").strip()

    if not uid or not email:
        return AuthOutcome(authenticated=False, error="Invalid Google identity payload.")

    if not email_verified or email != ALLOWED_OWNER_EMAIL:
        return AuthOutcome(
            authenticated=False,
            denied=True,
            denied_email=email,
            error=(
                f"Access denied for {email}. This workspace is strictly restricted "
                "to a single authorized owner."
            ),
        )

    return AuthOutcome(
        authenticated=True,
        user=AuthUser(
            uid=uid,
            email=email,
            name=str(decoded.get("name") or email.split("@")[0]),
            picture=str(decoded.get("picture") or ""),
        ),
    )


def get_auth_component():
    """Return the declared bidirectional Streamlit component for Google Sign-In."""
    import streamlit.components.v1 as components

    comp_dir = Path(__file__).resolve().parent.parent / "components" / "firebase_auth"
    return components.declare_component("botfather_firebase_auth", path=str(comp_dir))
