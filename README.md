# City of Choices — Emotional Intelligence Day 1

A browser-based workplace simulation and three arcade challenges designed to practise emotional intelligence through realistic choices, reflection, and feedback.

## Day 1 learning journey
1. **The EI Journey:** five connected workplace conversations focused on self-awareness, self-regulation, empathy, relationship management, and emotional resilience.
2. **Emotion Lab:** five scenario-based decisions about emotional triggers, feedback, assumptions, and thoughtful responses.
3. **Read the Room:** an emotion-cue matching game. All cards are visible for five seconds before they flip down. Choose from 6 to 25 pairs (12–50 cards).
4. **Pause Before You Play — Pingo:** Connect Four against the machine, with reflections on patience, frustration tolerance, and adapting to setbacks. Winning alone is not treated as an EI measure.

## EI capabilities
- **Self-awareness:** recognise your emotions, triggers, assumptions, and impact.
- **Self-regulation:** pause before responding and choose a helpful action.
- **Empathy:** consider another person's perspective without assuming you know their feelings.
- **Relationship management:** listen, address tension respectfully, and agree next steps.
- **Emotional resilience:** learn from feedback and recover after setbacks.

Scores are reflective indicators from a short playthrough, not a diagnosis or a fixed label of a player's emotional intelligence. Facial expressions and other cues are possibilities to explore, not proof of what someone feels.

## Run locally
Requirements: Node.js (LTS recommended) and npm.

1. Open the city-of-choices folder in VS Code.
2. Open **Terminal → New Terminal**.
3. Run:

   ```bash
   npm install
   npm run dev
   ```

4. Open the local URL Vite prints in the terminal (usually http://localhost:5173).

To create a production build, run npm run build. To preview it, run npm run preview.

## Notes
- The game uses browser-based HTML, CSS, and JavaScript.
- An internet connection may be needed for the Google Fonts used by the design; the game itself does not require a backend.
- The machine opponent is a lightweight local opponent, not an online or advanced AI service.
