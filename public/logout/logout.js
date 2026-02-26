import { loadAuthConfig, runLogout } from "/auth/pkce.js";

const message = document.getElementById("logoutMessage");

async function bootstrap() {
  try {
    const config = await loadAuthConfig();
    message.textContent = "Ending session with Keycloak...";
    await runLogout(config, { postLogoutPath: "/login/" });
  } catch (error) {
    message.textContent = `Logout failed: ${String(error instanceof Error ? error.message : error)}`;
  }
}

bootstrap();
