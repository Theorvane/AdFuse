import "@theorvane/design-system/styles.css";
import "./shell.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { getAuthEpoch, notifyUnauthorized } from "./auth/auth-actions.ts";
import { createAuthClient } from "./auth/auth-client.ts";
import { createStudioClient } from "./sources/client.ts";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("AdFuse Studio root container #root was not found");
}

const client = createStudioClient({
  fetch: window.fetch.bind(window),
  apiBase: import.meta.env.VITE_API_BASE,
  documentBase: document.baseURI,
  getAuthEpoch,
  onUnauthorized: notifyUnauthorized,
});

const authClient = createAuthClient({
  fetch: window.fetch.bind(window),
  apiBase: import.meta.env.VITE_API_BASE,
  documentBase: document.baseURI,
});

createRoot(container).render(
  <StrictMode>
    <App authClient={authClient} client={client} />
  </StrictMode>,
);
