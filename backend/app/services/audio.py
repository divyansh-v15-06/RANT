import os
import time
from google import genai
from backend.app.core.config import settings
import logging

logger = logging.getLogger(__name__)

def transcribe_audio_file(file_path: str, provider: str = "gemini", api_key: str = None) -> str:
    """
    Transcribes an audio file by calling the configured model provider's transcription API.
    Deletes the local file once finished.
    """
    active_key = api_key
    if not active_key:
        if provider == "gemini":
            active_key = settings.GEMINI_API_KEY
        elif provider == "groq":
            active_key = settings.GROQ_API_KEY
        elif provider == "openai":
            active_key = settings.OPENAI_API_KEY
            
    file_size = os.path.getsize(file_path)
    
    if not active_key:
        logger.warning(f"{provider.upper()} API key is not configured. Returning simulated transcript.")
        try:
            os.remove(file_path)
        except Exception:
            pass
        return f"Today I met Alice at GDG and we discussed starting the Echo project. (Mock transcription for {file_size} bytes audio clip)"
  
    try:
        ext = os.path.splitext(file_path)[1].lower()
        mime_type = "audio/webm"
        if ext == ".wav":
            mime_type = "audio/wav"
        elif ext == ".mp3":
            mime_type = "audio/mp3"
        elif ext in [".ogg", ".oga"]:
            mime_type = "audio/ogg"
        elif ext == ".m4a":
            mime_type = "audio/m4a"
            
        max_retries = 3
        retry_delay = 1.0
        
        for attempt in range(max_retries):
            try:
                if provider == "gemini":
                    logger.info(f"Reading local audio file {file_path} for inline transcription...")
                    with open(file_path, "rb") as f:
                        audio_bytes = f.read()
                        
                    from google.genai import types
                    client = genai.Client(api_key=active_key)
                    
                    logger.info(f"Transcribing audio inline via {settings.GEMINI_MODEL} (MIME: {mime_type})...")
                    response = client.models.generate_content(
                        model=settings.GEMINI_MODEL,
                        contents=[
                            types.Part.from_bytes(
                                data=audio_bytes,
                                mime_type=mime_type
                            ),
                            "Please transcribe this audio clip accurately into clean text. "
                            "Respond with ONLY the exact transcript text. Do not add any preamble, conversational replies, or formatting."
                        ]
                    )
                    transcript = response.text.strip()
                    
                elif provider == "groq":
                    from groq import Groq
                    client = Groq(api_key=active_key)
                    
                    logger.info(f"Transcribing audio via Groq Whisper ({file_path})...")
                    with open(file_path, "rb") as file_obj:
                        transcription = client.audio.transcriptions.create(
                            file=(os.path.basename(file_path), file_obj.read()),
                            model=settings.GROQ_TRANSCRIPTION_MODEL,
                            response_format="json"
                        )
                    transcript = transcription.text.strip()
                    
                elif provider == "openai":
                    from openai import OpenAI
                    client = OpenAI(api_key=active_key)
                    
                    logger.info(f"Transcribing audio via OpenAI Whisper ({file_path})...")
                    with open(file_path, "rb") as file_obj:
                        transcription = client.audio.transcriptions.create(
                            file=(os.path.basename(file_path), file_obj.read()),
                            model="whisper-1",
                            response_format="json"
                        )
                    transcript = transcription.text.strip()
                    
                # Clean up local file on success
                try:
                    os.remove(file_path)
                except Exception as e:
                    logger.error(f"Failed to remove local temporary audio file: {e}")
                return transcript
                
            except Exception as e:
                if "503" in str(e) or "temp" in str(e).lower() or "overloaded" in str(e).lower() or "demand" in str(e).lower():
                    if attempt < max_retries - 1:
                        logger.warning(f"{provider.upper()} API returned temporary error in audio transcription. Retrying in {retry_delay}s... (Attempt {attempt+1}/{max_retries})")
                        time.sleep(retry_delay)
                        retry_delay *= 2
                        continue
                raise e
        
    except Exception as e:
        logger.error(f"{provider.upper()} server-side audio transcription failed: {e}")
        # Clean up local file just in case of failure
        try:
            if os.path.exists(file_path):
                os.remove(file_path)
        except Exception:
            pass
        raise e
