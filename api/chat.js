export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY is missing" });
  }

  try {
    const {
      messages = [],
      deepMode = false,
      webSearch = false,
      deepResearch = false,
      language = "ar"
    } = req.body || {};

    const systemParts = [
      `You are A&M Chat. Always reply in ${language}.`,
      "Use LaTeX ($...$ or $$...$$) for math formulas."
    ];
    if (deepResearch) systemParts.push("Write a structured, detailed report with clear sections.");
    else if (deepMode) systemParts.push("Think step-by-step and verify edge cases.");

    const contents = messages.slice(-16).map((m) => {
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

    const model = deepResearch || deepMode ? "gemini-2.5-pro" : "gemini-2.5-flash";
    const body = {
      contents,
      systemInstruction: { parts: [{ text: systemParts.join("\n") }] },
      generationConfig: {
        temperature: deepResearch ? 0.4 : 0.7,
        maxOutputTokens: deepResearch ? 3072 : 1536
      }
    };

    if (webSearch || deepResearch) {
      body.tools = [{ google_search: {} }];
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({ error: data?.error?.message || "Gemini API error" });
    }

    const candidate = data?.candidates?.[0];
    const reply = (candidate?.content?.parts || []).map((p) => p.text || "").join("").trim();
    const chunks = candidate?.groundingMetadata?.groundingChunks || [];
    const sources = chunks
      .map((c) => c?.web)
      .filter((w) => w?.uri)
      .map((w) => ({ title: w.title || w.uri, url: w.uri }));

    return res.status(200).json({ reply, sources });
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Server error" });
  }
}
