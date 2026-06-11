const http = require("http");
const { Server } = require("socket.io");

const server = http.createServer();

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

const PORT = process.env.PORT || 4000;

// --- In-memory state ---
// Map of socketId -> User object
const users = new Map();
// Keep a rolling history of the last 50 messages
const msgHistory = [];
const MAX_MSG_HISTORY = 50;

// --- Colour & name helpers (mirrors frontend generate-random-cursor.ts) ---
const adjectives = [
  "Clever", "Brave", "Quick", "Silent", "Eager",
  "Bold", "Bright", "Fierce", "Gentle", "Mighty",
  "Noble", "Proud", "Swift", "Calm", "Daring",
];
const nouns = [
  "Tiger", "Lion", "Eagle", "Falcon", "Wolf",
  "Panther", "Hawk", "Bear", "Whale", "Fox",
  "Lynx", "Otter", "Serpent", "Dragon", "Phoenix",
];
const colors = [
  "#60a5fa", "#f87171", "#4ade80", "#facc15", "#c084fc",
  "#fb923c", "#f43f5e", "#818cf8", "#22d3ee", "#a3e635",
];

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function generateRandomCursor() {
  return {
    name: `${randomItem(adjectives)} ${randomItem(nouns)}`,
    color: randomItem(colors),
  };
}

// --- Broadcast current user list to everyone ---
function broadcastUsers() {
  const userList = Array.from(users.values());
  io.emit("users-updated", userList);
}

// --- Socket.io ---
io.on("connection", (socket) => {
  // Pull username from the connection query (set by frontend socketio.tsx)
  const queryUsername = socket.handshake.query.username;
  const { name: randomName, color } = generateRandomCursor();

  // Build the initial user object
  const user = {
    socketId: socket.id,
    name: queryUsername || randomName,
    color,
    pos: { x: 0, y: 0 },
    location: "",
    flag: "",
  };

  users.set(socket.id, user);
  console.log(`[connect]  ${user.name} (${socket.id})`);

  // 1. Send existing message history to the new client
  socket.emit("msgs-receive-init", msgHistory);

  // 2. Let everyone know the user list changed
  broadcastUsers();

  // --- cursor-change ---
  // Emitted by: remote-cursors.tsx  →  socket.emit("cursor-change", { pos, socketId })
  // Broadcast:  socket.on("cursor-changed", ...)  (note the past-tense event name)
  socket.on("cursor-change", (data) => {
    const existing = users.get(socket.id);
    if (!existing) return;

    const updated = { ...existing, pos: data.pos };
    users.set(socket.id, updated);

    // Broadcast to ALL OTHER clients
    socket.broadcast.emit("cursor-changed", {
      ...updated,
    });
  });

  // --- msg-send ---
  // Emitted by: online-users.tsx  →  socket.emit("msg-send", { content })
  // Broadcast:  socketio.tsx       →  socket.on("msg-receive", ...)
  socket.on("msg-send", (data) => {
    const sender = users.get(socket.id);
    if (!sender) return;

    const msg = {
      socketId: socket.id,
      username: sender.name,
      content: data.content,
      time: new Date(),
    };

    // Store in rolling history
    msgHistory.push(msg);
    if (msgHistory.length > MAX_MSG_HISTORY) msgHistory.shift();

    // Broadcast to ALL clients (including sender so they see their own message)
    io.emit("msg-receive", msg);
  });

  // --- username-change ---
  // Emitted by: online-users.tsx  →  socket.emit("username-change", { username })
  socket.on("username-change", (data) => {
    const existing = users.get(socket.id);
    if (!existing) return;

    users.set(socket.id, { ...existing, name: data.username });
    console.log(`[rename]   ${existing.name} → ${data.username} (${socket.id})`);
    broadcastUsers();
  });

  // --- disconnect ---
  socket.on("disconnect", () => {
    const leaving = users.get(socket.id);
    console.log(`[disconnect] ${leaving?.name} (${socket.id})`);
    users.delete(socket.id);
    broadcastUsers();
  });
});

server.listen(PORT, () => {
  console.log(`\n✅ WebSocket server running on http://localhost:${PORT}\n`);
});
