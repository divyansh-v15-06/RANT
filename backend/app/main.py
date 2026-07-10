from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.app.core.config import settings
from backend.app.db.postgres import engine, Base, SessionLocal
from backend.app.models.user import User
from backend.app.models.rant import Rant # Import to ensure registered on metadata
from backend.app.db.kuzu_graph import get_kuzu_db
from backend.app.db.chroma_vector import get_chroma_client
from backend.app.api import rants, chat, entities, tasks_reflections, auth
import logging

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# 1. Initialize PostgreSQL tables
logger.info("Initializing relational database tables...")
Base.metadata.create_all(bind=engine)

# 2. Seed default test user if database is empty
db = SessionLocal()
try:
    default_user = db.query(User).filter(User.email == "test@rant.ai").first()
    if not default_user:
        logger.info("Seeding default test user...")
        default_user = User(
            email="test@rant.ai",
            name="Rant Explorer",
            gemini_api_key=""
        )
        db.add(default_user)
        db.commit()
finally:
    db.close()

# 3. Warm up embedded graph and vector databases
logger.info("Initializing Kuzu Graph Database...")
try:
    get_kuzu_db()
except Exception as e:
    logger.error(f"Kuzu DB setup error: {e}")

logger.info("Initializing ChromaDB Vector Store...")
try:
    get_chroma_client()
except Exception as e:
    logger.error(f"ChromaDB setup error: {e}")

# 4. Instantiate FastAPI App
app = FastAPI(
    title=settings.PROJECT_NAME,
    description="A personal AI memory operating system that continuously learns about you.",
    version="1.0.0"
)

# 5. Set up CORS middleware
# Crucial for local dev to connect React (port 3000) to FastAPI (port 8000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, restrict to frontend domain
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 6. Include API Routers
app.include_router(rants.router, prefix=settings.API_V1_STR)
app.include_router(chat.router, prefix=settings.API_V1_STR)
app.include_router(entities.router, prefix=settings.API_V1_STR)
app.include_router(tasks_reflections.router, prefix=settings.API_V1_STR)
app.include_router(auth.router, prefix=settings.API_V1_STR)

@app.get("/")
def health_check():
    return {
        "status": "healthy",
        "project": settings.PROJECT_NAME,
        "api_prefix": settings.API_V1_STR,
        "byo_gemini_key_configured": bool(settings.GEMINI_API_KEY)
    }
