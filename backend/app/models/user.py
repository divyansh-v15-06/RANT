from sqlalchemy import Column, Integer, String, DateTime
from sqlalchemy.orm import relationship
from datetime import datetime
from backend.app.db.postgres import Base

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=True)
    google_id = Column(String, unique=True, nullable=True, index=True)  # Google OAuth sub ID
    avatar_url = Column(String, nullable=True)                           # Google profile photo
    hashed_password = Column(String, nullable=True)  # Optional for password auth
    gemini_api_key = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    rants = relationship("Rant", back_populates="user", cascade="all, delete-orphan")
