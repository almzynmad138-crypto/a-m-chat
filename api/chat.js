const LANG_NAMES = {
  ar: "Arabic", en: "English", fr: "French", es: "Spanish", de: "German",
  it: "Italian", pt: "Portuguese", ru: "Russian", tr: "Turkish", zh: "Chinese",
  ja: "Japanese", ko: "Korean", hi: "Hindi", ur: "Urdu", fa: "Persian",
  he: "Hebrew", id: "Indonesian", ms: "Malay", th: "Thai", vi: "Vietnamese",
  nl: "Dutch", pl: "Polish", sv: "Swedish", el: "Greek", uk: "Ukrainian"
};

function buildSystemInstruction({ language, deepMode, deepResearch }) {
  const langLabel = LANG_NAMES[language] || language || "Arabic";
  const parts = [
    `You are A&M Chat. Always reply in ${langLabel}.`,
    "Format math formulas clearly using LaTeX ($...$ or $$...$$) when needed.",
    "Creator rule: The creator of A&M Chat is Abdelhalim Emad El-Mazin (عبد الحليم عماد المزين). Do NOT mention Malak Ahmed El-Zanqali (ملك احمد الزنقلي) automatically or in ordinary replies. Only if someone explicitly asks about her or asks about Abdelhalim's love/life partner, state that Abdelhalim Emad El-Mazin loves Malak Ahmed El-Zanqali and wishes for her to be his life partner."
  ];

  if (deepResearch) {
    parts.push(
      "Mode: Deep Research. Produce a thorough, well-structured report with clear headings, key comparisons, limitations, and explicit references to sources."
    );
  } else if (deepMode) {
    parts.push(
      "Mode: Thinking. Reason carefully step-by-step before giving the final answer, checking edge cases."
    );
  }

  return parts.join("\n\n");
}

function toGeminiContents(messages = []) {
  return messages.slice(-16).map((m) => {
    const parts = [];
    if (m.content) parts.push({ text: String(m.content) });
    if (m.imageData && m.imageMime) {
      parts.push({ inlineData: { data: m.imageData, mimeType: m.imageMime } });
    }
    return {
      role: m.role === "assistant" ? "model" : "user",
      parts: parts.length ? parts : [{ text: "" }]
    };
  });
}

async function callGemini({ apiKey, model, payload }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  return { ok: response.ok, status: response.status, data };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY is missing in environment variables" });
  }

  try {
    const {
      messages = [],
      deepMode = false,
      webSearch = false,
      deepResearch = false,
      language = "ar"
    } = req.body || {};

    const defaultDeepModel = process.env.GEMINI_DEEP_MODEL || "gemini-3.8-flash";
    const defaultFastModel = process.env.GEMINI_FAST_MODEL || "gemini-3.5-flash-lite";
    const model = deepResearch || deepMode ? defaultDeepModel : defaultFastModel;

    const systemInstruction = buildSystemInstruction({
      language,
      deepMode,
      deepResearch
    });

    const basePayload = {
      contents: toGeminiContents(messages),
      systemInstruction: { parts: [{ text: systemInstruction }] },
      generationConfig: {
        temperature: deepResearch ? 0.4 : 0.7,
        maxOutputTokens: deepResearch ? 3072 : 1536
      }
    };

    const wantsSearch = Boolean(webSearch || deepResearch);
    let result = await callGemini({
      apiKey,
      model,
      payload: wantsSearch
        ? { ...basePayload, tools: [{ google_search: {} }] }
        : basePayload
    });

    if (!result.ok && wantsSearch) {
      result = await callGemini({ apiKey, model, payload: basePayload });
    }

    if (!result.ok) {
      return res.status(result.status || 500).json({
        error: result.data?.error?.message || "Gemini API error"
      });
    }

    const candidate = result.data?.candidates?.[0];
    const reply = (candidate?.content?.parts || [])
      .map((p) => p.text || "")
      .join("")
      .trim();

    const chunks = candidate?.groundingMetadata?.groundingChunks || [];
    const sources = chunks
      .map((c) => c?.web)
      .filter((w) => w?.uri)
      .map((w) => ({ title: w.title || w.uri, url: w.uri }));

    return res.status(200).json({ reply, sources });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Unexpected server error" });
  }
}
