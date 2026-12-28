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
    return res.status(503).json({ error: "Gemini is not configured. Add GEMINI_API_KEY to the server environment." });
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

  try {
    const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({ model: "gemini-3.8-flash", input: prompt })
    });
    const result = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      console.error("Gemini API error", upstream.status, result?.error?.message || "Unknown upstream error");
      return res.status(upstream.status === 429 ? 429 : 502).json({
        error: upstream.status === 429
          ? "Gemini's current free quota or rate limit has been reached. Try again later."
          : "Gemini could not answer this request. Check API access and the server logs."
      });
    }
    let reply = String(result.output_text || "");
    if (!reply && Array.isArray(result.steps)) {
      reply = result.steps
        .filter((step) => step.type === "model_output")
        .flatMap((step) => Array.isArray(step.content) ? step.content : [])
        .filter((item) => item.type === "text")
        .map((item) => item.text || "")
        .join("\n");
    }
    if (!reply.trim()) return res.status(502).json({ error: "Gemini returned an empty response. Please try again." });
    return res.status(200).json({ reply: reply.trim().slice(0, 1800) });
  } catch (error) {
    console.error("Gemini request failed", error);
    return res.status(502).json({ error: "Could not connect to Gemini. Please try again." });
  }
}
