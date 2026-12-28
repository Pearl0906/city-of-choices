// Vercel serverless endpoint for Gemini-powered workplace character conversations.
// Configure GEMINI_API_KEY in Vercel Project Settings > Environment Variables.
// Never expose the API key in browser-side JavaScript.
export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: "Gemini is not configured. Add GEMINI_API_KEY to the server environment, then redeploy this branch." });
  }

  const body = req.body || {};
  const message = String(body.message || "").trim().slice(0, 1500);
  if (!message) return res.status(400).json({ error: "Please enter or speak a response first." });

  const character = String(body.character || "Workplace colleague").slice(0, 100);
  const role = String(body.role || "Colleague").slice(0, 120);
  const mission = String(body.mission || "Emotional intelligence practice").slice(0, 180);
  const scenario = String(body.scenario || "").slice(0, 3000);
  const choices = Array.isArray(body.choices) ? body.choices.slice(0, 4).map((item) =>
    String(item.option || "") + ". " + String(item.label || "").slice(0, 250)
  ).join("\n") : "";

  const prompt = [
    "You are role-playing a realistic character in City of Choices, a workplace emotional-intelligence learning game.",
    "Stay in character as " + character + ", whose role is " + role + ".",
    "This is a supportive learning simulation. Respond naturally to the player's exact message, not with a generic lecture.",
    "Keep replies to 2–4 sentences, warm and believable. Do not claim to know the player's private feelings.",
    "If useful, model self-awareness, self-regulation, empathy, respectful communication, or resilience without naming every skill.",
    "Do not choose an answer for the player or reveal a 'correct option'. The player will still choose from the game options.",
    "Mission: " + mission,
    "Current scenario: " + scenario,
    "Available response choices for context only:\n" + choices,
    "Player says: " + message,
    "Reply as the character only."
  ].join("\n\n");

  // Gemini may return 503 when a model's serving capacity is temporarily saturated.
  // Try a second current model for transient capacity/rate-limit errors.
  const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);

  try {
    let lastStatus = 502;
    let lastMessage = "";

    for (let index = 0; index < models.length; index += 1) {
      const model = models[index];
      let upstream;
      try {
        upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { maxOutputTokens: 300, temperature: 0.7 }
          })
        });
      } catch (error) {
        if (error?.name === "AbortError") throw error;
        console.error("Gemini connection failed", JSON.stringify({ model, message: String(error?.message || error).slice(0, 200) }));
        return res.status(502).json({ error: "Could not connect to Gemini. Please try again." });
      }

      const result = await upstream.json().catch(() => ({}));
      if (upstream.ok) {
        const reply = (result?.candidates?.[0]?.content?.parts || [])
          .filter((part) => typeof part.text === "string")
          .map((part) => part.text)
          .join("\n").trim();
        if (!reply) return res.status(502).json({ error: "Gemini returned an empty response. Please try again." });
        console.info("Gemini response succeeded", JSON.stringify({ model }));
        return res.status(200).json({ reply: reply.slice(0, 1800) });
      }

      lastStatus = upstream.status;
      lastMessage = String(result?.error?.message || "");
      console.error("Gemini API error", JSON.stringify({ model, status: lastStatus, message: lastMessage.slice(0, 300) }));

      // Only retry on transient capacity/rate-limit/server errors. Do not mask key or request errors.
      if (![429, 500, 502, 503, 504].includes(lastStatus)) break;
      if (index < models.length - 1) {
        console.warn("Trying Gemini fallback model", JSON.stringify({ from: model, to: models[index + 1], status: lastStatus }));
        continue;
      }
    }

    if (lastStatus === 400) {
      return res.status(502).json({ error: "Gemini rejected the request. Check the model name and request format." });
    }
    if (lastStatus === 401 || lastStatus === 403) {
      return res.status(502).json({ error: "Gemini rejected the API key or its permissions. Check GEMINI_API_KEY in Vercel and confirm Gemini API access is enabled." });
    }
    if (lastStatus === 404) {
      return res.status(502).json({ error: "Gemini model is unavailable for this API key. Check model access in Google AI Studio." });
    }
    if (lastStatus === 429) {
      return res.status(429).json({ error: "Gemini's available quota or rate limit is exhausted for the configured models. Please try again later." });
    }
    if (lastStatus === 503 || lastStatus === 504) {
      return res.status(503).json({ error: "Gemini is temporarily overloaded on both available models. Please try again shortly." });
    }
    return res.status(502).json({ error: "Gemini could not answer this request. Check the API key, model access, and Vercel logs." });
  } catch (error) {
    if (error?.name === "AbortError") {
      console.error("Gemini request timed out after 18 seconds");
      return res.status(504).json({ error: "Gemini took too long to respond. Please try again." });
    }
    console.error("Gemini request failed", error);
    return res.status(502).json({ error: "Could not connect to Gemini. Please try again." });
  } finally {
    clearTimeout(timeout);
  }
}
