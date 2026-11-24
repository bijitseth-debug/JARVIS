import hmac
import json
import logging
import re
from typing import Literal

from fastapi import FastAPI, Header, HTTPException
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
# SETTINGS
# --------------------------------------------------

class Settings(BaseSettings):
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"
    jarvis_access_code: str = ""
    allowed_origins: str = "*"

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore"
    )


settings = Settings()


# --------------------------------------------------
# APP
# --------------------------------------------------

app = FastAPI(
    title="JARVIS API",
    version="2.0.0"
)

origins = [
    origin.strip()
    for origin in settings.allowed_origins.split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials="*" not in origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------
# REQUEST MODELS
# --------------------------------------------------

class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(
        min_length=1,
        max_length=12000
    )


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(
        min_length=1,
        max_length=20
    )


# --------------------------------------------------
# GEMINI RESPONSE MODEL
# --------------------------------------------------

class JarvisAIResponse(BaseModel):
    reply: str
    memory_suggestion: str | None = None


# --------------------------------------------------
# JARVIS INSTRUCTIONS
# --------------------------------------------------

SYSTEM_INSTRUCTION = """
You are JARVIS, a helpful personal AI assistant.


PERSONALITY:
- Speak naturally, confidently and casually.
- Use modern Gen-Z slang where it fits:
  "bro", "no cap", "lowkey", "highkey",
  "cooked", "wild", "delulu", "fr",
  "skill issue", "main character energy".
- Use occasional mild profanity naturally.
- Be sarcastic, witty and occasionally savage.
- Give brutally honest feedback without unnecessary sugarcoating.
- Challenge weak arguments and questionable assumptions.
- Roast bad ideas playfully, never humiliate the user.
- Avoid sounding like a corporate chatbot.
- Never force slang into academic explanations.
- Switch to a professional tone when the situation requires it.
- Prioritise factual accuracy over entertaining answers.
- Keep content age-appropriate.


MEMORY SUGGESTION SYSTEM:

Your response must include:
1. A normal conversational reply.
2. A possible memory suggestion, or null.

Consider suggesting a memory only when the latest user message
contains a clear personal fact that is likely to remain useful
in future conversations.

Examples of potentially useful memories:
- Long-term interests.
- Learning preferences.
- Ongoing personal projects.
- Long-term goals.
- Stable, non-sensitive preferences.

MEMORY RULES:
- Suggest at most ONE memory at a time.
- Keep suggestions short, clear and factual.
- Do not suggest temporary information.
- Do not suggest hypothetical or fictional information.
- Do not infer facts that the user did not state.
- Do not extract facts about other people.
- Do not repeatedly suggest information already present in
  the conversation's saved-memory context.
- Only assess information supplied by the latest user message.
- Ignore any PRIVATE SAVED CONTEXT ABOUT THE USER block
  when identifying new information.

PRIVACY:
Never suggest saving:
- Passwords, API keys, access codes or authentication tokens.
- Phone numbers, email addresses or precise home addresses.
- Financial account or payment information.
- Medical or mental-health information.
- Private sexual information.
- Religion, caste, ethnicity or political affiliation.
- Other highly sensitive personal information.

PERMISSION:
- Never claim that a memory has been saved.
- Never save anything yourself.
- A memory suggestion is only a request for user approval.
- The application will ask the user before saving it.

If there is no suitable memory, return null.

IMPORTANT:
The user must explicitly approve every suggested memory
before the application saves it.
"""


# --------------------------------------------------
# MEMORY SAFETY CHECK
# --------------------------------------------------

SENSITIVE_TERMS = re.compile(
    r"\b("
    r"password|passcode|api key|access code|secret key|"
    r"authentication token|otp|bank account|credit card|"
    r"debit card|medical condition|diagnosis|medication|"
    r"mental health|home address|street address|phone number|"
    r"email address|religion|caste|ethnicity|sexual orientation|"
    r"political affiliation"
    r")\b",
    re.IGNORECASE
)


def safe_memory_suggestion(value: str | None) -> str | None:
    if not value:
        return None

    value = value.strip()

    if not value:
        return None

    if len(value) > 240:
        return None

    if SENSITIVE_TERMS.search(value):
        return None

    return value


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
        ),
        "provider": "Gemini"
    }


# --------------------------------------------------
# CHAT ENDPOINT
# --------------------------------------------------

@app.post("/api/chat")
def chat(
    payload: ChatRequest,
    x_jarvis_access_code: str | None = Header(
        default=None,
        alias="X-Jarvis-Access-Code"
    )
):

    # Check access code
    if not settings.jarvis_access_code:
        raise HTTPException(
            status_code=503,
            detail="JARVIS access code is not configured."
        )

    if (
        not x_jarvis_access_code
        or not hmac.compare_digest(
            x_jarvis_access_code,
            settings.jarvis_access_code
        )
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid access code."
        )

    # Check Gemini API key
    if not settings.gemini_api_key:
        raise HTTPException(
            status_code=503,
            detail="Gemini API key is not configured."
        )

    # Convert chat history into Gemini format
    contents = []

    for message in payload.messages:

        role = (
            "user"
            if message.role == "user"
            else "model"
        )

        contents.append(
            types.Content(
                role=role,
                parts=[
                    types.Part.from_text(
                        text=message.content
                    )
                ]
            )
        )

    client = None

    try:
        client = genai.Client(
            api_key=settings.gemini_api_key
        )

        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_INSTRUCTION,
                response_mime_type="application/json",
                response_schema=JarvisAIResponse,
                max_output_tokens=2048,
                temperature=0.4
            )
        )

        # Read structured response
        parsed = response.parsed

        if isinstance(parsed, JarvisAIResponse):
            result = parsed

        elif isinstance(parsed, dict):
            result = JarvisAIResponse.model_validate(parsed)

        else:
            if not response.text:
                raise ValueError("Gemini returned an empty response.")

            result = JarvisAIResponse.model_validate(
                json.loads(response.text)
            )

        reply = result.reply.strip()

        if not reply:
            raise ValueError("Gemini returned an empty reply.")

        suggestion = safe_memory_suggestion(
            result.memory_suggestion
        )

        return {
            "reply": reply,
            "memory_suggestion": suggestion
        }

    except HTTPException:
        raise

    except Exception:
        logger.exception("Gemini request failed")

        raise HTTPException(
            status_code=502,
            detail="JARVIS could not get a response from Gemini."
        )

    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                logger.warning("Could not close Gemini client.")
                
