import os
from pydantic_settings import BaseSettings
from pydantic import Field

class Settings(BaseSettings):
    PROJECT_NAME: str = "Rant AI Memory OS"
    API_V1_STR: str = "/api"
    
    # Database Configurations
    # Default to a local SQLite database file in the data directory if not provided
    DATABASE_URL: str = Field(
        default="postgresql://neondb_owner:npg_OU7dP5oklzMI@ep-steep-cloud-at53twg3-pooler.c-9.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require",
        validation_alias="DATABASE_URL"
    )
    
    # Embedded Graph and Vector Database Paths
    KUZU_DB_PATH: str = Field(default="./data/kuzu_db/rant.db", validation_alias="KUZU_DB_PATH")
    CHROMA_DB_PATH: str = Field(default="./data/chroma_db", validation_alias="CHROMA_DB_PATH")
    
    # AI Credentials
    GEMINI_API_KEY: str = Field(default="", validation_alias="GEMINI_API_KEY")
    GEMINI_MODEL: str = Field(default="gemini-2.0-flash", validation_alias="GEMINI_MODEL")
    GEMINI_EMBEDDING_MODEL: str = Field(default="gemini-embedding-001", validation_alias="GEMINI_EMBEDDING_MODEL")
    
    # Groq Configurations
    GROQ_API_KEY: str = Field(default="", validation_alias="GROQ_API_KEY")
    GROQ_MODEL: str = Field(default="llama-3.3-70b-versatile", validation_alias="GROQ_MODEL")
    GROQ_TRANSCRIPTION_MODEL: str = "whisper-large-v3"
    
    # OpenAI Configurations
    OPENAI_API_KEY: str = Field(default="", validation_alias="OPENAI_API_KEY")
    OPENAI_MODEL: str = Field(default="gpt-4o-mini", validation_alias="OPENAI_MODEL")
    
    # Auth Security Configurations
    JWT_SECRET: str = Field(default="supersecretkeyforrantmemoryosdevelopmentonly", validation_alias="JWT_SECRET")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # 1 week
    
    # Google OAuth Configurations
    # Get your Client ID from: console.cloud.google.com → APIs & Services → Credentials
    GOOGLE_CLIENT_ID: str = Field(default="", validation_alias="GOOGLE_CLIENT_ID")
    GOOGLE_CLIENT_SECRET: str = Field(default="", validation_alias="GOOGLE_CLIENT_SECRET")
    FRONTEND_ORIGINS: str = Field(default="http://localhost:3000", validation_alias="FRONTEND_ORIGINS")
    
    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        extra = "ignore"

settings = Settings()

# Ensure all database directories exist
os.makedirs("./data", exist_ok=True)
os.makedirs("./data/kuzu_db", exist_ok=True)
os.makedirs("./data/chroma_db", exist_ok=True)
