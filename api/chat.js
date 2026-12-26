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

    // وضع توليد الصور
    if (mode === "image") {
      if (!prompt || !String(prompt).trim()) {
        return res.status(400).json({ error: "اكتب وصف الصورة المطلوب توليدها" });
      }

      const imgModel = "imagen-3.0-generate-002";
      const imgUrl = `https://generativelanguage.googleapis.com/v1beta/models/${imgModel}:predict?key=${encodeURIComponent(apiKey)}`;

      const imgRes = await fetch(imgUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instances: [{ prompt: String(prompt).trim() }],
          parameters: { sampleCount: 1 }
        })
      });

      const imgData = await imgRes.json();
      if (!imgRes.ok) {
        return res.status(imgRes.status).json({
          error: imgData.error?.message || "تعذر توليد الصورة حالياً"
        });
      }

      const b64 = imgData.predictions?.[0]?.bytesBase64Encoded;
      if (!b64) {
        return res.status(500).json({ error: "لم تصل بيانات الصورة من الخادم" });
      }

      return res.status(200).json({ image: `data:image/png;base64,${b64}` });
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
            "5. اكتب بالعربية الفصحى المبسطة والمنظمة (عناوين ونقاط وأكواد عند الحاجة)."
        }
      ]
    };

    // آخر 24 رسالة لتقليل البطء والأخطاء مع الحفاظ على السياق
    const recentMessages = messages.slice(-24);

    const contents = recentMessages.map((m) => {
      const parts = [];
      if (m.content) parts.push({ text: String(m.content) });
      if (m.imageData && m.imageMime) {
        parts.push({
          inlineData: {
            mimeType: m.imageMime,
            data: m.imageData
          }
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

    const data = await response.json();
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
