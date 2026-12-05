from app.ai.client import AIServiceError, ConfigurableLLMClient
from app.core.rate_limit import SlidingWindowRateLimiter
from app.schemas.ai import (
    SupportChatRequest,
    SupportChatResponse,
    SupportedLanguage,
)
from fastapi import HTTPException, status

support_chat_rate_limiter = SlidingWindowRateLimiter(max_attempts=20, window_seconds=60)

_LANGUAGE_NAMES: dict[SupportedLanguage, str] = {
    "en": "English",
    "hi": "Hindi (हिन्दी, Devanagari script only)",
    "pa": "Punjabi (ਪੰਜਾਬੀ, Gurmukhi script only)",
}

_RATE_LIMIT_ERRORS: dict[SupportedLanguage, str] = {
    "en": "Too many support chat requests. Please wait a minute before trying again.",
    "hi": "बहुत अधिक सहायता चैट अनुरोध भेजे गए हैं। कृपया एक मिनट प्रतीक्षा करें और पुनः प्रयास करें।",
    "pa": "ਬਹੁਤ ਜ਼ਿਆਦਾ ਸਹਾਇਤਾ ਚੈਟ ਬੇਨਤੀਆਂ ਭੇਜੀਆਂ ਗਈਆਂ ਹਨ। ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਮਿੰਟ ਉਡੀਕ ਕਰੋ ਅਤੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
}

_TOPIC_RESPONSES: dict[str, dict[SupportedLanguage, str]] = {
    "auth": {
        "en": (
            "SurveySphere supports three roles: Admin, Supervisor, and Field Worker. "
            "Field Workers can register on /register or accept an Admin email invitation, "
            "and anyone can reset a forgotten password via /forgot-password."
        ),
        "hi": (
            "SurveySphere में तीन भूमिकाएँ हैं: एडमिन (Admin), सुपरवाइज़र (Supervisor), और फील्ड वर्कर (Field Worker)। "
            "फील्ड वर्कर /register पर पंजीकरण कर सकते हैं या एडमिन के ईमेल निमंत्रण से जुड़ सकते हैं। "
            "पासवर्ड भूलने पर /forgot-password से नया पासवर्ड सेट किया जा सकता है।"
        ),
        "pa": (
            "SurveySphere ਵਿੱਚ ਤਿੰਨ ਭੂਮਿਕਾਵਾਂ ਹਨ: ਐਡਮਿਨ (Admin), ਸੁਪਰਵਾਈਜ਼ਰ (Supervisor), ਅਤੇ ਫੀਲਡ ਵਰਕਰ (Field Worker)। "
            "ਫੀਲਡ ਵਰਕਰ /register 'ਤੇ ਰਜਿਸਟਰ ਕਰ ਸਕਦੇ ਹਨ ਜਾਂ ਐਡਮਿਨ ਦੇ ਈਮੇਲ ਸੱਦੇ ਰਾਹੀਂ ਸ਼ਾਮਲ ਹੋ ਸਕਦੇ ਹਨ। "
            "ਪਾਸਵਰਡ ਭੁੱਲਣ 'ਤੇ /forgot-password ਰਾਹੀਂ ਰੀਸੈਟ ਕੀਤਾ ਜਾ ਸਕਦਾ ਹੈ।"
        ),
    },
    "tasks": {
        "en": (
            "Admins create parent campaigns, surveys, and location-linked tasks in Task Management, "
            "assign them to Field Workers, and track email notification status. Field Workers view "
            "assigned tasks under My Tasks and open linked forms in Conduct Survey."
        ),
        "hi": (
            "एडमिन Task Management में मुख्य अभियान, सर्वेक्षण और स्थान-आधारित कार्य बनाते हैं, "
            "उन्हें फील्ड वर्कर को सौंपते हैं और ईमेल सूचना स्थिति देखते हैं। फील्ड वर्कर My Tasks में "
            "सौंपे गए कार्य देखते हैं और Conduct Survey में फ़ॉर्म भरते हैं।"
        ),
        "pa": (
            "ਐਡਮਿਨ Task Management ਵਿੱਚ ਮੁੱਖ ਮੁਹਿੰਮਾਂ, ਸਰਵੇਖਣ ਅਤੇ ਸਥਾਨ-ਅਧਾਰਤ ਕੰਮ ਬਣਾਉਂਦੇ ਹਨ, "
            "ਉਨ੍ਹਾਂ ਨੂੰ ਫੀਲਡ ਵਰਕਰਾਂ ਨੂੰ ਸੌਂਪਦੇ ਹਨ ਅਤੇ ਈਮੇਲ ਸੂਚਨਾ ਦੀ ਸਥਿਤੀ ਦੇਖਦੇ ਹਨ। ਫੀਲਡ ਵਰਕਰ My Tasks ਵਿੱਚ "
            "ਆਪਣੇ ਸੌਂਪੇ ਕੰਮ ਦੇਖਦੇ ਹਨ ਅਤੇ Conduct Survey ਵਿੱਚ ਫਾਰਮ ਭਰਦੇ ਹਨ।"
        ),
    },
    "gps": {
        "en": (
            "Live GPS tracking requires explicit Field Worker consent before starting a session. "
            "Once browser location permission is granted, live coordinates update on the Admin "
            "Live Tracking map with live, stale, last-known, and geofence boundary status."
        ),
        "hi": (
            "लाइव GPS ट्रैकिंग शुरू करने से पहले फील्ड वर्कर की स्पष्ट सहमति आवश्यक है। "
            "ब्राउज़र लोकेशन अनुमति मिलने के बाद, लाइव निर्देशांक एडमिन के Live Tracking मानचित्र पर "
            "लाइव, स्टेल, अंतिम-ज्ञात और जियोफ़ेंस स्थिति के साथ दिखाई देते हैं।"
        ),
        "pa": (
            "ਲਾਈਵ GPS ਟਰੈਕਿੰਗ ਸ਼ੁਰੂ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਫੀਲਡ ਵਰਕਰ ਦੀ ਸਪਸ਼ਟ ਸਹਿਮਤੀ ਲਾਜ਼ਮੀ ਹੈ। "
            "ਬ੍ਰਾਊਜ਼ਰ ਲੋਕੇਸ਼ਨ ਇਜਾਜ਼ਤ ਮਿਲਣ ਤੋਂ ਬਾਅਦ, ਲਾਈਵ ਨਿਰਦੇਸ਼ਾਂਕ ਐਡਮਿਨ ਦੇ Live Tracking ਨਕਸ਼ੇ 'ਤੇ "
            "ਲਾਈਵ, ਸਟੇਲ, ਆਖਰੀ-ਜਾਣੀ ਅਤੇ ਜੀਓਫੈਂਸ ਸਥਿਤੀ ਸਮੇਤ ਦਿਖਾਈ ਦਿੰਦੇ ਹਨ।"
        ),
    },
    "surveys": {
        "en": (
            "Surveys are built in Survey Studio with immutable published versions, conditional logic, "
            "and required-question validation. Field Workers can save drafts, submit online or offline "
            "(synced via IndexedDB), and Supervisors/Admins review and approve or request corrections."
        ),
        "hi": (
            "सर्वेक्षण Survey Studio में प्रकाशित संस्करणों, सशर्त लॉजिक और अनिवार्य प्रश्न सत्यापन के साथ बनाए जाते हैं। "
            "फील्ड वर्कर ड्राफ़्ट सहेज सकते हैं, ऑनलाइन या ऑफ़लाइन सबमिट कर सकते हैं, और सुपरवाइज़र/एडमिन समीक्षा कर "
            "उन्हें स्वीकृत या सुधार के लिए वापस भेज सकते हैं।"
        ),
        "pa": (
            "ਸਰਵੇਖਣ Survey Studio ਵਿੱਚ ਪ੍ਰਕਾਸ਼ਿਤ ਸੰਸਕਰਣਾਂ, ਸ਼ਰਤੀਆ ਤਰਕ ਅਤੇ ਲਾਜ਼ਮੀ ਸਵਾਲ ਜਾਂਚ ਨਾਲ ਬਣਾਏ ਜਾਂਦੇ ਹਨ। "
            "ਫੀਲਡ ਵਰਕਰ ਡਰਾਫ਼ਟ ਸੁਰੱਖਿਅਤ ਕਰ ਸਕਦੇ ਹਨ, ਔਨਲਾਈਨ ਜਾਂ ਔਫਲਾਈਨ ਜਮ੍ਹਾਂ ਕਰ ਸਕਦੇ ਹਨ, ਅਤੇ ਸੁਪਰਵਾਈਜ਼ਰ/ਐਡਮਿਨ "
            "ਸਮੀਖਿਆ ਕਰਕੇ ਮਨਜ਼ੂਰ ਜਾਂ ਸੋਧ ਲਈ ਵਾਪਸ ਭੇਜ ਸਕਦੇ ਹਨ।"
        ),
    },
    "language": {
        "en": (
            "SurveySphere supports English, Hindi (हिन्दी), and Punjabi (ਪੰਜਾਬੀ — Gurmukhi script). "
            "Use the language selector in the header or sidebar at any time to switch languages without logging out."
        ),
        "hi": (
            "SurveySphere केवल तीन भाषाओं का समर्थन करता है: English, हिंदी और ਪੰਜਾਬੀ (गुरमुखी लिपि)। "
            "आप बिना लॉग-आउट हुए हेडर या साइडबार में भाषा चयनकर्ता से कभी भी भाषा बदल सकते हैं।"
        ),
        "pa": (
            "SurveySphere ਤਿੰਨ ਭਾਸ਼ਾਵਾਂ ਦਾ ਸਮਰਥਨ ਕਰਦਾ ਹੈ: English, हिंदी ਅਤੇ ਪੰਜਾਬੀ (ਗੁਰਮੁਖੀ ਲਿਪੀ)। "
            "ਤੁਸੀਂ ਲੌਗ-ਆਊਟ ਹੋਏ ਬਿਨਾਂ ਹੈਡਰ ਜਾਂ ਸਾਈਡਬਾਰ ਵਿੱਚ ਭਾਸ਼ਾ ਚੋਣਕਾਰ ਰਾਹੀਂ ਕਿਸੇ ਵੀ ਸਮੇਂ ਭਾਸ਼ਾ ਬਦਲ ਸਕਦੇ ਹੋ।"
        ),
    },
    "default": {
        "en": (
            "SurveySphere is an end-to-end survey operations and field workforce platform. "
            "Ask me about login & roles, email verification, task assignments, GPS live tracking, "
            "offline drafts, response review, or switching between English, Hindi, and Punjabi."
        ),
        "hi": (
            "SurveySphere एक संपूर्ण सर्वेक्षण और फील्ड कार्यबल प्रबंधन प्लेटफ़ॉर्म है। "
            "आप मुझसे लॉगिन और भूमिकाओं, ईमेल सत्यापन, कार्य आवंटन, GPS लाइव ट्रैकिंग, "
            "ऑफ़लाइन ड्राफ़्ट, उत्तर समीक्षा, या भाषा बदलने के बारे में पूछ सकते हैं।"
        ),
        "pa": (
            "SurveySphere ਇੱਕ ਸੰਪੂਰਨ ਸਰਵੇਖਣ ਅਤੇ ਫੀਲਡ ਵਰਕਫੋਰਸ ਪ੍ਰਬੰਧਨ ਪਲੇਟਫਾਰਮ ਹੈ। "
            "ਤੁਸੀਂ ਮੈਨੂੰ ਲੌਗਇਨ ਅਤੇ ਭੂਮਿਕਾਵਾਂ, ਈਮੇਲ ਤਸਦੀਕ, ਕੰਮ ਵੰਡ, GPS ਲਾਈਵ ਟਰੈਕਿੰਗ, "
            "ਔਫਲਾਈਨ ਡਰਾਫ਼ਟ, ਜਵਾਬ ਸਮੀਖਿਆ, ਜਾਂ ਭਾਸ਼ਾ ਬਦਲਣ ਬਾਰੇ ਪੁੱਛ ਸਕਦੇ ਹੋ।"
        ),
    },
}


def _match_topic(text: str) -> str:
    lowered = text.lower()
    if any(k in lowered for k in ("language", "भाषा", "ਭਾਸ਼ਾ", "which language", "supported language")):
        return "language"
    if any(k in lowered for k in ("gps", "track", "location", "map", "geofence", "consent", "ट्रैक", "लोकेशन", "मानचित्र", "ਟਰੈਕ", "ਲੋਕੇਸ਼ਨ", "ਨਕਸ਼ਾ")):
        return "gps"
    if any(k in lowered for k in ("task", "assign", "campaign", "district", "कार्य", "अभियान", "ਕੰਮ", "ਮੁਹਿੰਮ")):
        return "tasks"
    if any(k in lowered for k in ("login", "register", "password", "verify", "email", "role", "लॉगिन", "पंजीकरण", "पासवर्ड", "ईमेल", "ਲੌਗਇਨ", "ਰਜਿਸਟਰ", "ਪਾਸਵਰਡ", "ਈਮੇਲ")):
        return "auth"
    if any(k in lowered for k in ("survey", "draft", "offline", "submit", "review", "approve", "सर्वे", "ड्राफ्ट", "ऑफ़लाइन", "समीक्षा", "ਸਰਵੇ", "ਡਰਾਫ਼ਟ", "ਔਫਲਾਈਨ", "ਸਮੀਖਿਆ")):
        return "surveys"
    return "default"


async def run_support_chat(
    payload: SupportChatRequest, *, rate_key: str
) -> SupportChatResponse:
    """Answer SurveySphere support questions strictly in English, Hindi, or Punjabi (Gurmukhi)."""
    try:
        support_chat_rate_limiter.check(rate_key)
    except HTTPException as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=_RATE_LIMIT_ERRORS[payload.language],
        ) from exc

    client = ConfigurableLLMClient()
    if client.is_configured():
        target_lang = _LANGUAGE_NAMES[payload.language]
        system_prompt = (
            "You are SurveySphere Help & Support AI. Answer questions accurately using ONLY real "
            "SurveySphere features: role-based access (Admin, Supervisor, Field Worker), Worker "
            "registration/invitations, password reset, Survey Studio, parent campaigns, Task "
            "Management, consent-based GPS live tracking, offline IndexedDB drafts/sync, "
            "response review/approval, analytics/exports, and 3-language support (English, Hindi, Punjabi). "
            "Never invent unimplemented features. Preserve conversation context across turns even if "
            f"the user switches languages. Reply strictly in {target_lang}. Return JSON: {{\"reply\": \"...\"}}."
        )
        history_block = "\n".join(
            f"{m.role.upper()}: {m.content}" for m in payload.history[-10:]
        )
        user_prompt = (
            f"Conversation history:\n{history_block}\n\nLatest user message:\n{payload.message}"
            if history_block
            else payload.message
        )
        try:
            data = await client.chat_json(system_prompt=system_prompt, user_prompt=user_prompt)
            reply = str(data.get("reply") or "").strip()
            if reply:
                return SupportChatResponse(
                    reply=reply, language=payload.language, source="llm"
                )
        except AIServiceError:
            pass

    topic = _match_topic(payload.message)
    if topic == "default" and payload.history:
        for prev in reversed(payload.history):
            matched = _match_topic(prev.content)
            if matched != "default":
                topic = matched
                break

    return SupportChatResponse(
        reply=_TOPIC_RESPONSES[topic][payload.language],
        language=payload.language,
        source="knowledge_base",
    )
