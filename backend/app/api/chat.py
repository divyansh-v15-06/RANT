from fastapi import APIRouter, HTTPException, status, Header, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from backend.app.services.chat import stream_chat_response
from backend.app.api.auth import get_current_user
from backend.app.models.user import User
import logging

router = APIRouter(prefix="/chat", tags=["Chat"])
logger = logging.getLogger(__name__)

class ChatQuery(BaseModel):
    query: str

@router.post("")
def chat_endpoint(
    payload: ChatQuery, 
    x_chat_provider: str | None = Header(default="gemini"),
    x_gemini_key: str | None = Header(default=None),
    x_groq_key: str | None = Header(default=None),
    x_openai_key: str | None = Header(default=None),
    user: User = Depends(get_current_user),
):
    if not payload.query.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Query content cannot be empty"
        )
        
    chat_provider = x_chat_provider or "gemini"
    if chat_provider == "gemini":
        active_key = x_gemini_key
    elif chat_provider == "groq":
        active_key = x_groq_key
    elif chat_provider == "openai":
        active_key = x_openai_key
    else:
        active_key = None
        
    try:
        # Returns a StreamingResponse with server-sent event formatting
        return StreamingResponse(
            stream_chat_response(payload.query, user_id=user.id, provider=chat_provider, api_key=active_key),
            media_type="text/event-stream"
        )
    except Exception as e:
        logger.error(f"Chat streaming endpoint failed: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Chat generation failed: {str(e)}"
        )
