from fastapi import APIRouter, Depends, HTTPException, status, Header
from sqlalchemy.orm import Session
from pydantic import BaseModel
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests
from backend.app.db.postgres import get_db
from backend.app.models.user import User
from backend.app.core.config import settings
import jwt
import logging
from datetime import datetime, timedelta, timezone

router = APIRouter(prefix="/auth", tags=["Auth"])
logger = logging.getLogger(__name__)


class GoogleAuthRequest(BaseModel):
    credential: str  # The Google JWT credential token from the frontend


class UserProfile(BaseModel):
    id: int
    email: str
    name: str | None
    avatar_url: str | None
    session_token: str | None = None

    class Config:
        from_attributes = True


def create_session_token(user_id: int, email: str) -> str:
    """Create a signed JWT session token for the user."""
    payload = {
        "sub": str(user_id),
        "email": email,
        "iat": datetime.now(timezone.utc),
        "exp": datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.ALGORITHM)


def verify_session_token(token: str) -> dict | None:
    """Verify a session token and return its payload, or None if invalid."""
    try:
        payload = jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.ALGORITHM])
        return payload
    except jwt.ExpiredSignatureError:
        return None
    except jwt.InvalidTokenError:
        return None


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    """Resolve and validate the account attached to a Bearer session token."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    payload = verify_session_token(authorization.removeprefix("Bearer ").strip())
    if not payload or not payload.get("sub"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired session")

    try:
        user_id = int(payload["sub"])
    except (TypeError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session subject")

    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session user no longer exists")
    return user


@router.post("/google", response_model=UserProfile)
def google_auth(payload: GoogleAuthRequest, db: Session = Depends(get_db)):
    """
    Verify a Google Identity Services credential token.
    Creates a new user or updates an existing one, then returns a session token.
    """
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth is not configured on this server. Set GOOGLE_CLIENT_ID in .env"
        )

    try:
        # Verify token with Google's servers
        id_info = id_token.verify_oauth2_token(
            payload.credential,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID
        )
    except ValueError as e:
        logger.error(f"Google token verification failed: {e}")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Google credential token"
        )

    google_sub = id_info["sub"]
    email = id_info.get("email", "")
    name = id_info.get("name", "")
    avatar_url = id_info.get("picture", None)
    if not email or not id_info.get("email_verified", False):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google account email must be verified",
        )

    # Upsert: find by google_id first, then by email (for existing mock users)
    user = db.query(User).filter(User.google_id == google_sub).first()
    if not user:
        user = db.query(User).filter(User.email == email).first()

    if user:
        # Update existing user with Google profile info
        user.google_id = google_sub
        user.name = name
        user.avatar_url = avatar_url
    else:
        # Create new user from Google profile
        user = User(
            email=email,
            name=name,
            google_id=google_sub,
            avatar_url=avatar_url,
            gemini_api_key=""
        )
        db.add(user)

    db.commit()
    db.refresh(user)

    session_token = create_session_token(user.id, user.email)
    logger.info(f"User {user.email} authenticated via Google OAuth")

    return UserProfile(
        id=user.id,
        email=user.email,
        name=user.name,
        avatar_url=user.avatar_url,
        session_token=session_token,
    )


@router.get("/me", response_model=UserProfile)
def get_me(user: User = Depends(get_current_user)):
    """Return the profile attached to the current valid session."""
    return UserProfile(id=user.id, email=user.email, name=user.name, avatar_url=user.avatar_url)
