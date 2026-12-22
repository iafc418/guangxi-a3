import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./styles.css";
import App from "./App.js";
import { isNative, loadSession } from "./socket.js";
import "./lobby.css";
import "./waiting.css";
import "./table-theme.css";

// Restore a seat on document load or an explicit host switch, never on a normal return to the lobby.
if (isNative && location.pathname === "/") {
  const saved = loadSession();
  const start = saved ? `/room/${saved.roomCode}` : null;
  if (start) history.replaceState(null, "", start);
}

const root = ReactDOM.createRoot(document.getElementById('root')!);
function render(mode:string) {
  root.render(<React.StrictMode><BrowserRouter key={mode}><App /></BrowserRouter></React.StrictMode>);
}
window.addEventListener('gx:hosting', () => {
  const saved = loadSession();
  history.replaceState(null, "", saved ? `/room/${saved.roomCode}` : "/");
  render('hosting');
});
render('client');
