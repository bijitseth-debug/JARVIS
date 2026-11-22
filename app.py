from typing import Literal
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from openai import OpenAI

class Settings(BaseSettings):
    openai_api_key: str = ""
    openai_model: str = "gpt-6.2-sol"
    allowed_origins: str = "*"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

settings = Settings()
app = FastAPI(title="JARVIS API", version="0.1.0")
origins = [x.strip() for x in settings.allowed_origins.split(",") if x.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=12000)

class ChatRequest(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=30)

@app.get("/health")
def health():
    return {"status": "ok", "configured": bool(settings.openai_api_key)}

@app.post("/api/chat")
def chat(payload: ChatRequest):
    if not settings.openai_api_key:
        raise HTTPException(status_code=503, detail="The server owner has not configured OPENAI_API_KEY.")
    try:
        client = OpenAI(api_key=settings.openai_api_key)
        response = client.responses.create(
            model=settings.openai_model,
            instructions=(
                "You are JARVIS, a female-voiced personal AI assistant. "
                "Be clear, useful, conversational, and honest about limitations. "
                "Do not claim to have performed device actions; this starter has no device-control tools."
            ),
            input=[{"role": m.role, "content": m.content} for m in payload.messages],
        )
        return {"reply": response.output_text}
    except Exception as exc:
        # Avoid leaking provider internals, credentials, or stack traces to clients.
        raise HTTPException(status_code=502, detail="The AI provider request failed. Check the server logs and model configuration.") from exc
