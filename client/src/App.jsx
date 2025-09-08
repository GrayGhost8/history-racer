import { useEffect, useState } from "react";
import { socket } from "./socket";

export default function App() {
  const [view, setView] = useState("home");
  const [question, setQuestion] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [name, setName] = useState(localStorage.getItem("name") || "");

  useEffect(() => {
    socket.on("lobby_update", () => setView("lobby"));
    socket.on("question", (q) => {
      setQuestion(q);
      setView("question");
    });
    socket.on("reveal", (r) => {
      setLeaderboard(r.leaderboard);
      setView("reveal");
    });
    socket.on("game_over", (r) => {
      setLeaderboard(r.leaderboard);
      setView("game_over");
    });
    return () => socket.off();
  }, []);

  const quickPlay = () => {
    localStorage.setItem("name", name || "Guest");
    socket.emit("quick_play", { name: name || "Guest" });
  };
  const answer = (i) =>
    socket.emit("answer", { index: question.index, choice: i });

  return (
    <div
      style={{
        padding: 24,
        maxWidth: 700,
        margin: "0 auto",
        fontFamily: "system-ui",
      }}
    >
      <h1>History Racer</h1>

      {view === "home" && (
        <div>
          <input
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ padding: 8, marginRight: 8 }}
          />
          <button onClick={quickPlay}>Quick Play</button>
        </div>
      )}

      {view === "lobby" && <p>Waiting for players… race starts soon!</p>}

      {view === "question" && question && (
        <div>
          <h2>{question.prompt}</h2>
          {question.choices.map((c, i) => (
            <button
              key={i}
              onClick={() => answer(i)}
              style={{ display: "block", margin: "8px 0" }}
            >
              {c}
            </button>
          ))}
          <p>
            Answer fast! Round closes at:{" "}
            {new Date(question.deadlineTs).toLocaleTimeString()}
          </p>
        </div>
      )}

      {view === "reveal" && (
        <div>
          <h3>Scores</h3>
          <ol>
            {leaderboard.map((p, i) => (
              <li key={i}>
                {p.name}: {p.score}
              </li>
            ))}
          </ol>
        </div>
      )}

      {view === "game_over" && (
        <div>
          <h2>Final Standings</h2>
          <ol>
            {leaderboard.map((p, i) => (
              <li key={i}>
                {p.name}: {p.score}
              </li>
            ))}
          </ol>
          <button onClick={() => location.reload()}>Play Again</button>
        </div>
      )}
    </div>
  );
}
