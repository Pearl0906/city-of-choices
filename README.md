# City of Choices — Four-Level Skills Game

A browser game about workplace decisions and professional skills.

## The four levels
1. **Trainee — A Day in the Life:** the original interactive city, workplace conversations, and decisions.
2. **Young Professional — The Pattern Lab:** five logic, data, and workplace problem-solving puzzles.
3. **Team Leader — The Memory Room:** object-card matching, with all cards visible for five seconds before they flip down. Choose up to 25 pairs (50 cards).
4. **Pingo — Connect Four:** a one-player red-vs-yellow Connect Four game. You play red against the machine.

Before each arcade challenge, an introduction explains the instructions, purpose, and related skills. The end-of-day reflection from the Trainee level includes a button to continue to Level 2.

## Run locally

Requirements: Node.js (LTS recommended) and npm.

1. Extract the ZIP folder.
2. Open the extracted `city-of-choices` folder in VS Code.
3. Open **Terminal → New Terminal**.
4. Run:

   ```bash
   npm install
   npm run dev
   ```

5. Open the local URL Vite prints in the terminal (usually `http://localhost:5173`).

To create a production build, run `npm run build`. To preview it, run `npm run preview`.

## Notes
- The game uses browser-based HTML, CSS, and JavaScript.
- An internet connection may be needed for the Google Fonts used by the original design; the game itself does not require a backend.
- The machine opponent is a lightweight local opponent, not an online or advanced AI service.
