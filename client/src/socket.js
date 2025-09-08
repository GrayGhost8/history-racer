import { io } from "socket.io-client";

console.log("VITE_SERVER_URL =", import.meta.env.VITE_SERVER_URL);

export const socket = io(
  import.meta.env.VITE_SERVER_URL || "http://localhost:8080",
  {
    transports: ["websocket"],
  }
);
