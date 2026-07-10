from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from backend.app.core.config import settings
from fastapi import Header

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

# Global dynamic database engines cache to prevent overhead
_dynamic_engines = {}

def get_db(x_database_url: str | None = Header(default=None)):
    """
    FastAPI dependency that returns a database session.
    If the client requests a dynamic database via the 'X-Database-Url' header,
    we create and cache a dynamic engine and auto-initialize tables.
    """
    if x_database_url:
        try:
            if x_database_url not in _dynamic_engines:
                dyn_connect_args = {}
                if x_database_url.startswith("sqlite"):
                    dyn_connect_args["check_same_thread"] = False
                
                dyn_engine = create_engine(x_database_url, connect_args=dyn_connect_args)
                # Auto-initialize schemas for the new target database
                Base.metadata.create_all(bind=dyn_engine)
                _dynamic_engines[x_database_url] = dyn_engine
                
            local_engine = _dynamic_engines[x_database_url]
            db_session = sessionmaker(autocommit=False, autoflush=False, bind=local_engine)()
            try:
                yield db_session
            finally:
                db_session.close()
            return
        except Exception as e:
            # Fall back to default DB if connection fails
            pass
            
    # Fallback to local server database config
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
