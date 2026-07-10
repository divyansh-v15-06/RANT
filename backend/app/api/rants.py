from fastapi import APIRouter, Depends, HTTPException, status, Header, File, UploadFile, BackgroundTasks
from sqlalchemy.orm import Session
from pydantic import BaseModel
from backend.app.db.postgres import get_db
from backend.app.services.memory_ingestion import ingest_user_rant, save_raw_rant, ingest_rant_background_task
from backend.app.models.user import User
from backend.app.api.auth import get_current_user
from backend.app.services.audio import transcribe_audio_file
import os
import shutil
import time


router = APIRouter(prefix="/rants", tags=["Rants"])

class RantCreate(BaseModel):
    content: str

class RantResponse(BaseModel):
    id: int
    content: str
    created_at: str

    class Config:
        from_attributes = True

def resolve_key(provider: str, gemini_key: str | None, groq_key: str | None, openai_key: str | None) -> str | None:
    """Pick the API key matching the given provider name."""
    if provider == "gemini":
        return gemini_key
    elif provider == "groq":
        return groq_key
    elif provider == "openai":
        return openai_key
    return None

@router.post("", response_model=RantResponse)
def create_rant(
    rant: RantCreate, 
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    # Each task can use its own dedicated AI provider
    x_extraction_provider: str | None = Header(default="gemini"),
    x_gemini_key: str | None = Header(default=None),
    x_groq_key: str | None = Header(default=None),
    x_openai_key: str | None = Header(default=None)
):
    if not rant.content.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Rant content cannot be empty"
        )
    
    extraction_provider = x_extraction_provider or "gemini"
    extraction_key = resolve_key(extraction_provider, x_gemini_key, x_groq_key, x_openai_key)

    try:
        # Save raw rant immediately
        db_rant = save_raw_rant(db, user.id, rant.content)
        # Queue extraction/indexing with its dedicated provider
        background_tasks.add_task(
            ingest_rant_background_task,
            db_rant.id,
            rant.content,
            user.id,
            db_rant.created_at,
            extraction_provider,
            extraction_key
        )
        return RantResponse(
            id=db_rant.id,
            content=db_rant.content,
            created_at=db_rant.created_at.isoformat()
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Ingestion setup failed: {str(e)}"
        )

@router.post("/audio", response_model=RantResponse)
async def create_rant_from_audio(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    # Separate providers: voice transcription vs. memory extraction
    x_transcription_provider: str | None = Header(default="gemini"),
    x_extraction_provider: str | None = Header(default="gemini"),
    x_gemini_key: str | None = Header(default=None),
    x_groq_key: str | None = Header(default=None),
    x_openai_key: str | None = Header(default=None)
):
    # Ensure audio temp directory exists
    temp_dir = "./data/audio"
    os.makedirs(temp_dir, exist_ok=True)
    
    # Generate temporary filepath
    ext = os.path.splitext(file.filename)[1] if file.filename else ".webm"
    temp_file_path = os.path.join(temp_dir, f"temp_{user.id}_{int(time.time())}{ext}")
    
    transcription_provider = x_transcription_provider or "gemini"
    extraction_provider = x_extraction_provider or "gemini"
    transcription_key = resolve_key(transcription_provider, x_gemini_key, x_groq_key, x_openai_key)
    extraction_key = resolve_key(extraction_provider, x_gemini_key, x_groq_key, x_openai_key)

    try:
        # Save uploaded file
        with open(temp_file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
            
        # Transcribe using its dedicated provider (e.g. Groq Whisper = fastest)
        transcript = transcribe_audio_file(temp_file_path, provider=transcription_provider, api_key=transcription_key)
        
        if not transcript.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Audio transcription resulted in empty text. Please speak clearly."
            )
            
        # Save raw rant immediately
        db_rant = save_raw_rant(db, user.id, transcript)
        # Queue extraction using its dedicated provider (e.g. OpenAI = best structured output)
        background_tasks.add_task(
            ingest_rant_background_task,
            db_rant.id,
            transcript,
            user.id,
            db_rant.created_at,
            extraction_provider,
            extraction_key
        )
        return RantResponse(
            id=db_rant.id,
            content=db_rant.content,
            created_at=db_rant.created_at.isoformat()
        )
    except Exception as e:
        # Clean up temporary file on failure
        if os.path.exists(temp_file_path):
            try:
                os.remove(temp_file_path)
            except Exception:
                pass
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Audio ingestion failed: {str(e)}"
        )

