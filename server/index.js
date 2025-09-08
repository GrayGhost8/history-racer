import "dotenv/config";
import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";

const app = express();
app.use(cors());

// ✅ Health route for Fly checks & sanity tests
app.get("/", (_req, res) => {
  res.send("History Racer server is up");
});

const server = http.createServer(app);

// ✅ Lock CORS to your client in prod (fallback to * for local/dev)
const allowedOrigin = process.env.CLIENT_ORIGIN || "*";
const io = new Server(server, {
  cors: { origin: allowedOrigin, methods: ["GET", "POST"] },
});

// ---- In-memory game state (MVP) ----
const rooms = new Map(); // roomId -> { id, players, state, qIndex, questions, answers, started, startTimer }

function makeRoom() {
  const id = Math.random().toString(36).slice(2, 7);
  rooms.set(id, {
    id,
    players: new Map(), // socketId -> { name, score }
    state: "lobby", // 'lobby' | 'question' | 'reveal' | 'finished'
    qIndex: 0,
    questions: [],
    answers: new Map(), // socketId -> { choice, ts }
    started: false,
    startTimer: null,
  });
  return id;
}

function pickQuestions(n = 5) {
  const bank = [
    {
      prompt: "Year of the fall of Western Rome?",
      choices: ["410", "476", "509", "622"],
      correct_index: 1,
    },
    {
      prompt: "Who won the Battle of Hastings?",
      choices: ["Harold", "William", "Edward", "Henry"],
      correct_index: 1,
    },
    {
      prompt: "Start of WWI?",
      choices: ["1912", "1914", "1916", "1918"],
      correct_index: 1,
    },
    {
      prompt: "Magna Carta signed?",
      choices: ["1066", "1215", "1320", "1492"],
      correct_index: 1,
    },
    {
      prompt: "French Revolution began?",
      choices: ["1776", "1789", "1799", "1812"],
      correct_index: 1,
    },
  ];
  return bank.sort(() => Math.random() - 0.5).slice(0, n);
}

function startQuestion(room) {
  room.state = "question";
  room.answers.clear();
  const q = room.questions[room.qIndex];
  const deadlineTs = Date.now() + 8000;
  io.to(room.id).emit("question", {
    index: room.qIndex,
    prompt: q.prompt,
    choices: q.choices,
    deadlineTs,
  });
  setTimeout(() => endQuestion(room), 8000);
}

function endQuestion(room) {
  room.state = "reveal";
  const q = room.questions[room.qIndex];
  const results = [];
  for (const [sid, ans] of room.answers.entries()) {
    results.push({ sid, correct: ans.choice === q.correct_index, ts: ans.ts });
  }
  // Sort: correct first, then fastest
  results.sort((a, b) => b.correct - a.correct || a.ts - b.ts);

  // Award points to correct answers: 6,5,4,... minimum 1
  let award = 6;
  for (const r of results) {
    if (!r.correct) continue;
    const p = room.players.get(r.sid);
    if (p) p.score += Math.max(1, award--);
  }

  io.to(room.id).emit("reveal", {
    correctIndex: q.correct_index,
    leaderboard: [...room.players.values()].sort((a, b) => b.score - a.score),
  });

  room.qIndex++;
  if (room.qIndex < room.questions.length) {
    setTimeout(() => startQuestion(room), 2000);
  } else {
    // ✅ Game over — reset room so a new batch can play again
    room.state = "finished";
    io.to(room.id).emit("game_over", {
      leaderboard: [...room.players.values()].sort((a, b) => b.score - a.score),
    });

    // Reset for the next game
    room.started = false;
    room.qIndex = 0;
    room.questions = [];
    room.answers.clear();

    // (Optional) If all players left, clean up the room
    if (room.players.size === 0) rooms.delete(room.id);
  }
}

function maybeAutoStart(room) {
  // Start when enough players or after a short lobby wait
  if (room.started || room.state !== "lobby") return;

  // Auto-start after 10s if not already started
  if (!room.startTimer) {
    room.startTimer = setTimeout(() => {
      if (room.state === "lobby" && room.players.size > 0 && !room.started) {
        room.started = true;
        room.questions = pickQuestions(5);
        startQuestion(room);
      }
      room.startTimer = null;
    }, 10000);
  }

  // Or start immediately if we hit a threshold
  if (room.players.size >= 4) {
    if (room.startTimer) {
      clearTimeout(room.startTimer);
      room.startTimer = null;
    }
    room.started = true;
    room.questions = pickQuestions(5);
    startQuestion(room);
  }
}

io.on("connection", (socket) => {
  socket.on("quick_play", ({ name }) => {
    // Find an existing lobby or create a new one
    let targetId;
    for (const [id, r] of rooms) {
      if (r.state === "lobby" && r.players.size < 6) {
        targetId = id;
        break;
      }
    }
    if (!targetId) targetId = makeRoom();

    const room = rooms.get(targetId);
    socket.join(targetId);

    // Add player
    const playerName = (name || "Guest").slice(0, 16);
    room.players.set(socket.id, { name: playerName, score: 0 });

    // Notify lobby
    io.to(targetId).emit("lobby_update", {
      players: [...room.players.values()],
    });

    // Maybe start the game (fresh lobby or after a finished round)
    maybeAutoStart(room);

    // Receive an answer (only once per question)
    socket.on("answer", ({ index, choice }) => {
      const rm = rooms.get(targetId);
      if (!rm) return;
      if (rm.state !== "question" || index !== rm.qIndex) return;
      if (rm.answers.has(socket.id)) return;
      rm.answers.set(socket.id, { choice, ts: Date.now() });
    });

    socket.on("disconnect", () => {
      const r = rooms.get(targetId);
      if (!r) return;
      r.players.delete(socket.id);
      io.to(targetId).emit("lobby_update", {
        players: [...r.players.values()],
      });

      // Clean up empty rooms
      if (r.players.size === 0) {
        if (r.startTimer) {
          clearTimeout(r.startTimer);
          r.startTimer = null;
        }
        rooms.delete(targetId);
      }
    });
  });
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`Server on http://localhost:${PORT}`);
  if (allowedOrigin !== "*") {
    console.log(`CORS origin: ${allowedOrigin}`);
  }
});
