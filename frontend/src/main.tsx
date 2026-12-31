import "@theorvane/design-system/styles.css";
import "./shell.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { getAuthEpoch, notifyUnauthorized } from "./auth/auth-actions.ts";
import { createAuthClient } from "./auth/auth-client.ts";
import { createDesktopAuthClient } from "./host/desktop-auth-client.ts";
import { createDesktopStudioClient } from "./host/desktop-client.ts";
import { detectDesktopHost } from "./host/host-capability.ts";
import { createStudioClient } from "./sources/client.ts";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("AdFuse Studio root container #root was not found");
}

const host = detectDesktopHost(globalThis);
const client =
  host.bridge === null
    ? createStudioClient({
        fetch: window.fetch.bind(window),
        apiBase: import.meta.env.VITE_API_BASE,
        documentBase: document.baseURI,
        getAuthEpoch,
        onUnauthorized: notifyUnauthorized,
      })
    : createDesktopStudioClient(host.bridge, {
        documentBase: window.location.href,
        getAuthEpoch,
        onUnauthorized: notifyUnauthorized,
      });

const authClient =
  host.bridge === null
    ? createAuthClient({
        fetch: window.fetch.bind(window),
        apiBase: import.meta.env.VITE_API_BASE,
        documentBase: document.baseURI,
      })
    : createDesktopAuthClient(host.bridge, { documentBase: window.location.href });

createRoot(container).render(
  <StrictMode>
    <App authClient={authClient} client={client} hostCapability={host.capability} />
  </StrictMode>,
);
