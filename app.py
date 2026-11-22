import secrets
from typing import Literal

from fastapi import FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from openai import OpenAI


class Settings(BaseSettings):
    openai_api_key: str = ""
    openai_model: str = "gpt-6.2-sol"
    jarvis_access_code: str = ""
    allowed_origins: str = "*"

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
        case_sensitive=False
    )


settings = Settings()

app = FastAPI(title="JARVIS API", version="0.2.0")

origins = [
    x.strip()
    for x in settings.allowed_origins.split(",")
    if x.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-Jarvis-Access-Code"],
)


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=12000)


class ChatRequest(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=30)


def verify_access_code(code: str):
    if not settings.jarvis_access_code:
        raise HTTPException(
            status_code=503,
            detail="JARVIS access code is not configured."
        )

    if not secrets.compare_digest(
        code,
        settings.jarvis_access_code
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid JARVIS access code."
        )


@app.get("/health")
def health():
    return {
        "status": "ok",
        "api_configured": bool(settings.openai_api_key),
        "access_code_configured": bool(settings.jarvis_access_code)
    }


@app.post("/api/chat")
def chat(
    payload: ChatRequest,
    access_code: str = Header(
        default="",
        alias="X-Jarvis-Access-Code"
    )
):
    verify_access_code(access_code)

    if not settings.openai_api_key:
        raise HTTPException(
            status_code=503,
            detail="OpenAI API key is not configured."
        )

    try:
        client = OpenAI(api_key=settings.openai_api_key)

        response = client.responses.create(
            model=settings.openai_model,
            instructions=(
                "You are JARVIS, a female-voiced personal AI assistant. "
                "Be clear, useful, conversational, and honest about limitations. "
                "Do not claim to perform device actions unless tools are actually available."
            ),
            input=[
                {"role": m.role, "content": m.content}
                for m in payload.messages
            ],
        )

        return {"reply": response.output_text}

        except Exception as exc:
        print(
            f"OpenAI API error: {type(exc).__name__}: {exc}",
            flush=True
        )

        raise HTTPException(
            status_code=502,
            detail="The AI provider request failed. Check Render logs."
        ) from exc
