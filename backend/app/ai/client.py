import json
import re
from typing import Type, TypeVar

from fastapi import HTTPException, status
import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import get_settings

T = TypeVar("T", bound=BaseModel)


class AIServiceError(HTTPException):
    pass


def _extract_json_block(raw_text: str) -> str:
    cleaned = raw_text.strip()
    fenced = re.search(r"```(?:json)?\s*(\{.*\}|\[.*\])\s*```", cleaned, flags=re.DOTALL)
    if fenced:
        return fenced.group(1)
    first_brace = cleaned.find("{")
    last_brace = cleaned.rfind("}")
    if first_brace != -1 and last_brace != -1 and last_brace > first_brace:
        return cleaned[first_brace : last_brace + 1]
    return cleaned


class ConfigurableLLMClient:
    """Adapter supporting OpenAI-compatible and Gemini REST APIs with strict schema validation."""

    def __init__(self) -> None:
        self.settings = get_settings()

    def is_configured(self) -> bool:
        return bool(self.settings.AI_ENABLED and self.settings.AI_API_KEY.strip())

    def ensure_configured(self) -> None:
        if not self.is_configured():
            raise AIServiceError(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "AI service is not configured. Enable AI_ENABLED=true and set AI_API_KEY in "
                    "backend/.env, or continue using the manual Survey Studio."
                ),
            )

    async def generate_structured(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        response_model: Type[T],
    ) -> T:
        self.ensure_configured()
        provider = self.settings.AI_PROVIDER.strip().lower()
        timeout = httpx.Timeout(self.settings.AI_TIMEOUT_SECONDS)

        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                if provider == "gemini":
                    raw_text = await self._call_gemini(client, system_prompt, user_prompt)
                else:
                    raw_text = await self._call_openai_compatible(client, system_prompt, user_prompt)
        except httpx.TimeoutException:
            raise AIServiceError(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail="AI provider request timed out. Please retry or use manual builder.",
            )
        except httpx.HTTPError as exc:
            raise AIServiceError(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"AI provider connection failed: {type(exc).__name__}",
            )

        json_str = _extract_json_block(raw_text)
        try:
            parsed = json.loads(json_str)
            return response_model.model_validate(parsed)
        except (json.JSONDecodeError, ValidationError) as exc:
            raise AIServiceError(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"AI provider returned invalid structured format: {type(exc).__name__}",
            )

    async def _call_openai_compatible(
        self, client: httpx.AsyncClient, system_prompt: str, user_prompt: str
    ) -> str:
        base = self.settings.AI_BASE_URL.rstrip("/")
        resp = await client.post(
            f"{base}/chat/completions",
            headers={
                "Authorization": f"Bearer {self.settings.AI_API_KEY}",
                "Content-Type": "application/json",
            },
            json={
                "model": self.settings.AI_MODEL,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
            },
        )
        if resp.status_code == 429:
            raise AIServiceError(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="AI provider rate limit exceeded. Please wait and try again.",
            )
        if resp.status_code >= 400:
            raise AIServiceError(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"AI provider error ({resp.status_code})",
            )
        data = resp.json()
        return str(data["choices"][0]["message"]["content"])

    async def _call_gemini(
        self, client: httpx.AsyncClient, system_prompt: str, user_prompt: str
    ) -> str:
        model = self.settings.AI_MODEL
        base = (
            self.settings.AI_BASE_URL.rstrip("/")
            if "generativelanguage" in self.settings.AI_BASE_URL
            else "https://generativelanguage.googleapis.com/v1beta"
        )
        resp = await client.post(
            f"{base}/models/{model}:generateContent",
            params={"key": self.settings.AI_API_KEY},
            json={
                "systemInstruction": {"parts": [{"text": system_prompt}]},
                "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                "generationConfig": {
                    "temperature": 0.2,
                    "responseMimeType": "application/json",
                },
            },
        )
        if resp.status_code == 429:
            raise AIServiceError(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="AI provider rate limit exceeded. Please wait and try again.",
            )
        if resp.status_code >= 400:
            raise AIServiceError(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"AI provider error ({resp.status_code})",
            )
        data = resp.json()
        return str(data["candidates"][0]["content"]["parts"][0]["text"])
