import {
  beginPkceLogin,
  completePkceLogin,
  ensureActiveSession,
  loadAuthConfig,
  readNextPathFromUrl,
} from "/auth/pkce.js";

const loginButton = document.getElementById("loginBtn");
const message = document.getElementById("loginMessage");

function setMessage(text, type = "muted") {
  message.textContent = text;
  message.classList.toggle("error", type === "error");
}

async function bootstrap() {
  try {
    const config = await loadAuthConfig();
    const nextPath = readNextPathFromUrl("/dashboard/");

    if (!config.enabled) {
      loginButton.disabled = true;
      setMessage("Keycloak gateway authentication is disabled on this environment.");
      return;
    }

    const callbackResult = await completePkceLogin(config, {
      redirectUri: `${window.location.origin}/login/`,
    });

    if (callbackResult.handled && callbackResult.session) {
      const redirectPath = callbackResult.nextPath || nextPath;
      setMessage(`Authentication successful. Redirecting to ${redirectPath} ...`);
      window.location.replace(redirectPath);
      return;
    }

    const session = await ensureActiveSession(config);
    if (session?.accessToken) {
      setMessage(`Session is active. Redirecting to ${nextPath} ...`);
      window.location.replace(nextPath);
      return;
    }

    setMessage("Sign in to continue.");
    loginButton.disabled = false;
    loginButton.addEventListener("click", async () => {
      loginButton.disabled = true;
      setMessage("Redirecting to Keycloak...");
      await beginPkceLogin(config, {
        nextPath,
        redirectUri: `${window.location.origin}/login/`,
      });
    });
  } catch (error) {
    loginButton.disabled = true;
    setMessage(String(error instanceof Error ? error.message : error), "error");
  }
}

bootstrap();
