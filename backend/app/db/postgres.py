from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from backend.app.core.config import settings

# If sqlite is used, allow same thread queries for FastAPI integration
connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    """Yield the server-managed relational database session.

    Database targets are a deployment concern, not a client request: accepting a
    connection URL in a browser header would allow a user to redirect requests to
    another database and bypass account isolation.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
