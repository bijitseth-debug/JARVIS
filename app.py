
import logging
import secrets
from typing import Literal

from fastapi import FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from google import genai
from google.genai import types


# --------------------------------------------------
# LOGGING
# --------------------------------------------------

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("jarvis")


# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

class Settings(BaseSettings):
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"
    jarvis_access_code: str = ""
    allowed_origins: str = "*"

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
        case_sensitive=False
    )


settings = Settings()


# --------------------------------------------------
# APP
# --------------------------------------------------

app = FastAPI(
    title="JARVIS API",
    version="1.0.0"
)

origins = [
    item.strip()
    for item in settings.allowed_origins.split(",")
    if item.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=[
        "Content-Type",
        "X-Jarvis-Access-Code"
    ],
)


# --------------------------------------------------
# REQUEST MODELS
# --------------------------------------------------

class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(
        min_length=1,
        max_length=12000
    )


class ChatRequest(BaseModel):
    messages: list[Message] = Field(
        min_length=1,
        max_length=30
    )


# --------------------------------------------------
# ACCESS CODE VERIFICATION
# --------------------------------------------------

def verify_access_code(access_code: str):
    if not settings.jarvis_access_code:
        raise HTTPException(
            status_code=503,
            detail="JARVIS access code is not configured on the server."
        )

    if not secrets.compare_digest(
        access_code,
        settings.jarvis_access_code
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid JARVIS access code."
        )


# --------------------------------------------------
# HEALTH CHECK
# --------------------------------------------------

@app.get("/health")
def health():
    return {
        "status": "ok",
        "configured": bool(
            settings.gemini_api_key
            and settings.jarvis_access_code
        )
    }


# --------------------------------------------------
# CHAT ENDPOINT
# --------------------------------------------------

@app.post("/api/chat")
def chat(
    payload: ChatRequest,
    access_code: str = Header(
        default="",
        alias="X-Jarvis-Access-Code"
    )
):

    verify_access_code(access_code)

    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key is not configured."
        )

    if not settings.gemini_model:
        raise HTTPException(
            status_code=503,
            detail="Gemini model is not configured."
        )

    client = None

    try:
        client = genai.Client(
            api_key=settings.gemini_api_key,
            http_options=types.HttpOptions(
                timeout=60000
            )
        )

        # Convert conversation history to Gemini format.
        contents = [
            {
                "role": (
                    "model"
                    if message.role == "assistant"
                    else "user"
                ),
                "parts": [
                    {"text": message.content}
                ]
            }
            for message in payload.messages
        ]

        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=(
                    "You are JARVIS, a female-voiced personal AI assistant. "
                    "Be clear, useful, conversational, and honest about "
                    "your capabilities and limitations. "
                    "Never claim to have performed device actions unless "
                    "an actual tool confirms that action."
                ),
                max_output_tokens=2048
            )
        )

        reply = response.text

        if not reply:
            logger.error("Gemini returned an empty response.")

            raise HTTPException(
                status_code=502,
                detail="The AI provider returned an empty response."
            )

        return {
            "reply": reply
        }

    except HTTPException:
        raise

    except Exception as exc:
        logger.exception(
            "Gemini API error: %s: %s",
            type(exc).__name__,
            str(exc)[:1500]
        )

        raise HTTPException(
            status_code=502,
            detail=(
                "The AI provider request failed. "
                "Check Render logs for the exact error."
            )
        ) from exc

    finally:
        if client is not None:
            client.close()
