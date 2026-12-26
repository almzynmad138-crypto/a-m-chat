export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY غير مضبوط على السيرفر" });
  }

  try {
    const { messages, mode, prompt, deepMode } = req.body || {};

    if (mode === "image") {
      const cleanPrompt = String(prompt || "").trim();
      if (!cleanPrompt) {
        return res.status(400).json({ error: "اكتب وصف الصورة المطلوب توليدها" });
      }

      const imageCandidates = [
        { model: "imagen-4.0-generate-001", type: "imagen" },
        { model: "imagen-3.0-generate-002", type: "imagen" },
        { model: "gemini-2.5-flash-image", type: "gemini-img" }
      ];

      let lastError = "تعذر توليد الصورة حالياً";

      for (const item of imageCandidates) {
        try {
          if (item.type === "imagen") {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${item.model}:predict?key=${encodeURIComponent(apiKey)}`;
            const r = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                instances: [{ prompt: cleanPrompt }],
                parameters: { sampleCount: 1 }
              })
            });
            const data = await r.json().catch(() => ({}));
            if (r.ok && data.predictions?.[0]?.bytesBase64Encoded) {
              return res.status(200).json({
                image: `data:image/png;base64,${data.predictions[0].bytesBase64Encoded}`
              });
            }
            lastError = data.error?.message || lastError;
          } else {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${item.model}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const r = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts: [{ text: cleanPrompt }] }],
                generationConfig: { responseModalities: ["IMAGE", "TEXT"] }
              })
            });
            const data = await r.json().catch(() => ({}));
            const parts = data.candidates?.[0]?.content?.parts || [];
            const imgPart = parts.find((p) => p.inlineData?.data);
            if (r.ok && imgPart) {
              const mime = imgPart.inlineData.mimeType || "image/png";
              return res.status(200).json({
                image: `data:${mime};base64,${imgPart.inlineData.data}`
              });
            }
            lastError = data.error?.message || lastError;
          }
        } catch (e) {
          lastError = e.message || lastError;
        }
      }

      try {
        const encoded = encodeURIComponent(cleanPrompt);
        const fallbackUrl = `https://image.pollinations.ai/prompt/${encoded}?nologo=true`;
        const fbRes = await fetch(fallbackUrl);
        if (fbRes.ok) {
          const bytes = new Uint8Array(await fbRes.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 1) {
            binary += String.fromCharCode(bytes[i]);
          }
          const mime = fbRes.headers.get("content-type") || "image/jpeg";
          return res.status(200).json({
            image: `data:${mime};base64,${btoa(binary)}`
          });
        }
      } catch (_) {}

      return res.status(200).json({
        fallbackPrompt: true,
        reply:
          "توليد الصور المباشر من Gemini غير متاح على الخطة المجانية حالياً. استخدم الوصف ده:\n" +
          `Prompt: ${cleanPrompt}, ultra detailed, high resolution, cinematic lighting`
      });
    }

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "لا توجد رسائل لإرسالها" });
    }

    const systemInstruction = {
      parts: [
        {
          text:
            "أنت مساعد ذكاء اصطناعي فائق الدقة داخل تطبيق A&M Chat. " +
            "صُنّاع ومطوّرو التطبيق هما: عبدالحليم عماد المزين وملك احمد الزنقلي. " +
            "إذا سُئلت عن اسم التطبيق أو صُنّاعه، اذكر بوضوح أنه A&M Chat من تطوير عبدالحليم عماد المزين وملك احمد الزنقلي. " +
            "قواعد الذكاء والعمل:\n" +
            "1. افهم السياق الكامل للرسائل والصور المرفقة قبل الإجابة.\n" +
            "2. في المسائل العلمية والبرمجية والمنطقية: راجع خطواتك واعطِ حلاً واضحاً خطوة بخطوة مع النتيجة النهائية.\n" +
            "3. إذا كان السؤال غامضاً جداً أو ناقصاً، أجب بأفضل احتمال ثم اطرح سؤالاً مختصراً واحداً للتأكيد.\n" +
            "4. لا تختلق حقائق أو أكواد غير مؤكدة؛ وضّح الفرضيات إن وُجدت.\n" +
            "5. اكتب بالعربية الفصحى المبسطة والمنظمة."
        }
      ]
    };

    const contents = messages.slice(-24).map((m) => {
      const parts = [];
      if (m.content) parts.push({ text: String(m.content) });
      if (m.imageData && m.imageMime) {
        parts.push({
          inlineData: { mimeType: m.imageMime, data: m.imageData }
        });
      }
      return {
        role: m.role === "assistant" ? "model" : "user",
        parts: parts.length ? parts : [{ text: "" }]
      };
    });

    const model = "gemini-3.5-flash-lite";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction,
        contents,
        generationConfig: {
          temperature: deepMode ? 0.35 : 0.65,
          maxOutputTokens: deepMode ? 4096 : 2048
        }
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({
        error: data.error?.message || "خطأ من Gemini API"
      });
    }

    const reply =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "لم يصل رد من النموذج.";

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: err.message || "خطأ داخلي في السيرفر" });
  }
}
