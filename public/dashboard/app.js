function resolveApiBase(locationLike) {
  const origin = String(locationLike?.origin || "").replace(/\/+$/, "");
  const pathname = String(locationLike?.pathname || "");
  // Gitpod/remote IDEs may serve dashboard under a proxy prefix (e.g. /proxy/8000/dashboard/).
  const match = pathname.match(/^(.*)\/dashboard(?:\/.*)?$/);
  const prefix = match?.[1] ? String(match[1]).replace(/\/+$/, "") : "";
  return `${origin}${prefix}`;
}

function normalizeApiBase(raw) {
  const text = String(raw || "").trim().replace(/\/+$/, "");
  if (!text) return "";
  if (/^https?:\/\//i.test(text)) return text;
  if (text.startsWith("//")) return `${window.location.protocol}${text}`;
  if (text.startsWith("/")) return `${window.location.origin}${text}`;
  return `http://${text}`;
}

function buildApiBaseCandidates(locationLike) {
  const list = [];
  const pushUnique = (value) => {
    const normalized = normalizeApiBase(value);
    if (!normalized) return;
    if (!list.includes(normalized)) list.push(normalized);
  };

  pushUnique(resolveApiBase(locationLike));

  try {
    const params = new URLSearchParams(String(locationLike?.search || ""));
    pushUnique(params.get("apiBase"));
  } catch {
    // ignore invalid search params
  }

  const stored = (() => {
    try {
      return window.localStorage.getItem("dashboardApiBaseOverride");
    } catch {
      return "";
    }
  })();
  pushUnique(stored);

  // Fallback for desktop/webview launches where dashboard origin differs from backend origin.
  pushUnique("http://127.0.0.1:8000");
  pushUnique("http://localhost:8000");

  return list;
}

const API_CANDIDATES = buildApiBaseCandidates(window.location);
let API = API_CANDIDATES[0] || resolveApiBase(window.location);
const INTERNAL_AUTH_SESSION_KEY = "dashboardServiceInternalAuthSession";

function loadInternalAuthSession() {
  try {
    const raw = window.sessionStorage.getItem(INTERNAL_AUTH_SESSION_KEY);
    if (!raw) return { token: "", username: "", expiresAt: "" };
    const parsed = JSON.parse(raw);
    return {
      token: String(parsed?.token || ""),
      username: String(parsed?.username || ""),
      expiresAt: String(parsed?.expiresAt || ""),
    };
  } catch {
    return { token: "", username: "", expiresAt: "" };
  }
}

const initialInternalAuth = loadInternalAuthSession();
const LOCAL_LLM_PROVIDER_DEFAULT_MODEL = {
  local: "phi4:latest",
  huggingface: "ytu-ce-cosmos/Turkish-Llama-8b-Instruct-v0.1",
};
const LLM_EDITOR_PRESET_3_PAGES = {
  maxInputTokens: 7000,
  overlapTokens: 400,
  outputTokens: 1400,
  temperature: 0.2,
};
const LLM_EDITOR_WORDS_PER_TOKEN = 0.72;
const LLM_EDITOR_CHARS_PER_PAGE = 2500;

const state = {
  selectedArticleId: null,
  selectedNewsletterDoc: null,
  selectedNewsletterDocId: null,
  selectedCollection: null,
  selectedLanguage: "en",
  selectedVersionId: null,
  selectedSourceIndex: 0,
  newsletterDocs: [],
  selectedTrVariantId: null,
  selectedTrNewsletterDoc: null,
  selectedTrNewsletterDocId: null,
  selectedLocalLlmArticleId: null,
  selectedLocalLlmRunId: null,
  selectedLocalLlmSessionId: null,
  runLogsCache: {},
  versionStudioLayout: "stacked",
  activePipelineRun: null,
  sourcesCache: [],
  xUsersCache: [],
  cpoSourceConfigs: [],
  cpoLatestResults: [],
  cpoNotifications: [],
  cpoSchedulerJobs: [],
  llmEditor: {
    chunks: [],
    selectedChunkIndex: 0,
  },
  taxonomyGroups: [],
  taxonomyPacks: [],
  internalAuth: {
    token: initialInternalAuth.token,
    username: initialInternalAuth.username,
    expiresAt: initialInternalAuth.expiresAt,
  },
  tableState: {
    runs: { limit: 20, offset: 0, sortBy: "startedAt", sortDir: "desc" },
    sources: { limit: 50, offset: 0, sortBy: "priority", sortDir: "asc" },
    xusers: { limit: 50, offset: 0, sortBy: "priority", sortDir: "asc" },
    news: { limit: 150, offset: 0, sortBy: "publishedAt", sortDir: "desc" },
    newsTr: { limit: 200, offset: 0, sortBy: "articlePublishedAt", sortDir: "desc" },
    newsletterDocs: { limit: 20, offset: 0, sortBy: "updated_at", sortDir: "desc" },
    newsletterDocsTr: { limit: 50, offset: 0, sortBy: "updated_at", sortDir: "desc" },
    logs: { limit: 100, offset: 0, sortBy: "ts", sortDir: "desc" },
    localRuns: { limit: 50, offset: 0, sortBy: "createdAt", sortDir: "desc" },
    localSessions: { limit: 50, offset: 0, sortBy: "updatedAt", sortDir: "desc" },
    versions: { limit: 50, offset: 0, sortBy: "at", sortDir: "desc" },
    cpoResults: { limit: 50, offset: 0, sortBy: "cpoName", sortDir: "asc" },
    cpoNotifications: { limit: 50, offset: 0, sortBy: "createdAt", sortDir: "desc" },
  },
};

const tabs = document.querySelectorAll("nav button[data-tab]");
const tabSections = document.querySelectorAll(".tab");

function loadVersionStudioLayout() {
  try {
    const stored = window.localStorage.getItem("versionStudioLayout");
    if (stored === "split" || stored === "stacked") {
      return stored;
    }
  } catch {
    // ignore storage errors in privacy-restricted environments
  }
  return "stacked";
}

function applyVersionStudioLayout(layout) {
  const nextLayout = layout === "split" ? "split" : "stacked";
  state.versionStudioLayout = nextLayout;

  const versionsTab = document.getElementById("tab-versions");
  const switchButton = document.getElementById("versionLayoutSwitch");
  versionsTab?.classList.remove("vs-layout-stacked", "vs-layout-split");
  versionsTab?.classList.add(nextLayout === "split" ? "vs-layout-split" : "vs-layout-stacked");

  if (switchButton) {
    switchButton.textContent = `Layout: ${nextLayout === "split" ? "Split" : "Stacked"}`;
    switchButton.setAttribute("aria-label", `Version Studio layout is ${nextLayout}. Click to switch.`);
  }

  try {
    window.localStorage.setItem("versionStudioLayout", nextLayout);
  } catch {
    // ignore storage errors
  }
}

function activateTab(tabName) {
  tabs.forEach((item) => item.classList.toggle("active", item.dataset.tab === tabName));
  tabSections.forEach((section) => section.classList.toggle("active", section.id === `tab-${tabName}`));
}

for (const tab of tabs) {
  tab.addEventListener("click", async () => {
    try {
      const tabName = tab.dataset.tab;
      activateTab(tabName);
      if (tabName === "newsletter") {
        await refreshNewsletter();
      }
      if (tabName === "versions") {
        await refreshVersionStudio();
      }
      if (tabName === "xusers") {
        await refreshXUsers();
      }
      if (tabName === "cpo-sources") {
        await refreshCpoSources();
      }
      if (tabName === "cpo-results") {
        await refreshCpoResults();
      }
      if (tabName === "cpo-pipeline") {
        await Promise.all([refreshCpoPipelinePlan(), refreshCpoSchedulerJobs()]);
      }
      if (tabName === "news") {
        await refreshNews();
      }
      if (tabName === "news-tr") {
        await refreshTurkishNews();
      }
      if (tabName === "local-llm") {
        await refreshLocalLlm();
      }
      if (tabName === "llm-editor") {
        await refreshLlmEditor();
      }
      if (tabName === "newsletter-tr") {
        await refreshNewsletterTr();
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error("tab_refresh_failed", String(error instanceof Error ? error.message : error));
    }
  });
}

function isInternalProtectedPath(pathname) {
  const cleanPath = String(pathname || "").split("?")[0];
  return cleanPath === "/system/config"
    || cleanPath.startsWith("/system/config/")
    || cleanPath === "/system/secrets"
    || cleanPath.startsWith("/system/secrets/");
}

function persistInternalAuthSession() {
  try {
    if (state.internalAuth.token) {
      window.sessionStorage.setItem(
        INTERNAL_AUTH_SESSION_KEY,
        JSON.stringify({
          token: state.internalAuth.token,
          username: state.internalAuth.username || "",
          expiresAt: state.internalAuth.expiresAt || "",
        }),
      );
    } else {
      window.sessionStorage.removeItem(INTERNAL_AUTH_SESSION_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function renderInternalAuthStatus(message) {
  const statusEl = document.getElementById("internalAuthStatus");
  if (!statusEl) return;
  statusEl.textContent = String(message || "");
}

function syncInternalAuthUi() {
  const loginBtn = document.getElementById("internalAuthLoginBtn");
  const logoutBtn = document.getElementById("internalAuthLogoutBtn");
  const hasToken = Boolean(state.internalAuth.token);
  if (loginBtn) loginBtn.disabled = false;
  if (logoutBtn) logoutBtn.disabled = !hasToken;

  if (!hasToken) {
    renderInternalAuthStatus("Not authenticated for internal config/secrets API.");
    return;
  }

  const expiresLabel = state.internalAuth.expiresAt
    ? ` token expires ${formatDateTime(state.internalAuth.expiresAt)}`
    : "";
  const userLabel = state.internalAuth.username ? ` as ${state.internalAuth.username}` : "";
  renderInternalAuthStatus(`Authenticated${userLabel}.${expiresLabel}`);
}

function setInternalAuthSession(session) {
  state.internalAuth.token = String(session?.token || "");
  state.internalAuth.username = String(session?.username || "");
  state.internalAuth.expiresAt = String(session?.expiresAt || "");
  persistInternalAuthSession();
  syncInternalAuthUi();
}

function clearInternalAuthSession() {
  setInternalAuthSession({ token: "", username: "", expiresAt: "" });
}

async function loginInternalAuth(username, password) {
  const payload = await fetchJson("/authenticate", {
    method: "POST",
    body: JSON.stringify({ username, password }),
    skipInternalAuth: true,
  });
  const token = String(payload?.token || "").trim();
  if (!token) {
    throw new Error("Authentication response missing token");
  }
  setInternalAuthSession({
    token,
    username: String(username || ""),
    expiresAt: String(payload?.expiresAt || ""),
  });
}

async function logoutInternalAuth() {
  try {
    if (state.internalAuth.token) {
      await fetchJson("/logout", { method: "POST" });
    }
  } catch {
    // local session still cleared below
  }
  clearInternalAuthSession();
}

async function fetchJson(path, options = {}) {
  const {
    timeoutMs = 30_000,
    skipInternalAuth = false,
    ...fetchOptions
  } = options || {};
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), Number(timeoutMs) || 30_000);
  const normalizedPath = String(path || "");
  const absolutePath = /^https?:\/\//i.test(normalizedPath);
  const basePath = normalizedPath.startsWith("/") ? normalizedPath : `/${normalizedPath}`;
  const relativePath = absolutePath
    ? basePath
    : (basePath.startsWith("/api/") ? basePath : `/api${basePath}`);
  const candidates = absolutePath
    ? [normalizedPath]
    : [...new Set([API, ...API_CANDIDATES])]
      .filter(Boolean)
      .map((base) => `${base}${relativePath}`);
  const headers = {
    "Content-Type": "application/json",
    ...(fetchOptions.headers || {}),
  };
  if (!skipInternalAuth && isInternalProtectedPath(normalizedPath) && state.internalAuth.token) {
    headers.Authorization = `Bearer ${state.internalAuth.token}`;
  }

  try {
    let lastError = null;
    for (let index = 0; index < candidates.length; index += 1) {
      const targetUrl = candidates[index];
      try {
        const response = await fetch(targetUrl, {
          headers,
          signal: controller.signal,
          ...fetchOptions,
        });
        if (!response.ok) {
          const payload = await response.text();
          if (response.status === 401 && isInternalProtectedPath(normalizedPath)) {
            clearInternalAuthSession();
          }
          const staleGitpodEnvironment = /environment not found/i.test(payload);
          const hint = staleGitpodEnvironment
            ? " (Gitpod environment URL appears stale. Re-open the dashboard from the current workspace URL.)"
            : response.status === 401 && isInternalProtectedPath(normalizedPath)
              ? " (Authenticate from the Config & Secrets tab to access internal config/secrets APIs.)"
              : "";
          const error = new Error(`${response.status} ${normalizedPath} ${payload}${hint}`);
          const canFallback = !absolutePath && index < candidates.length - 1 && [404, 503].includes(response.status);
          if (canFallback) {
            lastError = error;
            continue;
          }
          throw error;
        }

        if (!absolutePath) {
          const matchedBase = targetUrl.slice(0, targetUrl.length - relativePath.length);
          if (matchedBase && matchedBase !== API) {
            API = matchedBase;
            try {
              window.localStorage.setItem("dashboardApiBaseOverride", matchedBase);
            } catch {
              // ignore storage errors
            }
          }
        }
        return response.status === 204 ? null : response.json();
      } catch (error) {
        const networkLike =
          error instanceof TypeError
          || /load failed|failed to fetch|networkerror/i.test(String(error instanceof Error ? error.message : error));
        const canFallback = !absolutePath && index < candidates.length - 1 && networkLike;
        if (canFallback) {
          lastError = error;
          continue;
        }
        throw error;
      }
    }
    throw lastError || new Error(`Unable to reach API for ${normalizedPath}`);
  } finally {
    window.clearTimeout(timer);
  }
}

function renderTable(containerId, rows) {
  const root = document.getElementById(containerId);
  if (!root) return;
  if (!rows || !rows.length) {
    root.innerHTML = "<p>No data</p>";
    return;
  }

  const columns = Object.keys(rows[0]);
  const head = `<tr>${columns.map((column) => `<th>${column}</th>`).join("")}</tr>`;
  const body = rows
    .map((row) => `<tr>${columns.map((column) => `<td>${formatCell(row[column])}</td>`).join("")}</tr>`)
    .join("");

  root.innerHTML = `<div class=\"table\"><table>${head}${body}</table></div>`;
}

function formatCell(value) {
  if (value == null) return "";
  if (typeof value === "object") return `<pre>${JSON.stringify(value, null, 2)}</pre>`;
  return String(value);
}

function formatDateTime(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleString();
}

function clampNumber(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(num, max));
}

function getTableState(key) {
  if (!state.tableState[key]) {
    state.tableState[key] = { limit: 50, offset: 0, sortBy: "id", sortDir: "desc" };
  }
  return state.tableState[key];
}

function sortArrow(key, column) {
  const table = getTableState(key);
  if (table.sortBy !== column) return "";
  return table.sortDir === "asc" ? " ▲" : " ▼";
}

function setTableSort(key, column, defaultDir = "desc") {
  const table = getTableState(key);
  if (table.sortBy === column) {
    table.sortDir = table.sortDir === "asc" ? "desc" : "asc";
  } else {
    table.sortBy = column;
    table.sortDir = defaultDir;
  }
  table.offset = 0;
}

function setTableOffset(key, offset) {
  const table = getTableState(key);
  table.offset = Math.max(0, Number(offset) || 0);
}

function renderPager(key, page, options = {}) {
  const table = getTableState(key);
  const total = Number(page?.total ?? 0);
  const limit = Number(page?.limit ?? table.limit);
  const offset = Number(page?.offset ?? table.offset);
  const shown = Math.max(0, Math.min(limit, total - offset));
  const from = total ? offset + 1 : 0;
  const to = total ? offset + shown : 0;
  const prevDisabled = offset <= 0 ? "disabled" : "";
  const nextDisabled = offset + shown >= total ? "disabled" : "";
  const label = options.label ? `<span class="muted">${escapeHtml(options.label)}</span>` : "";

  return `
    <div class="row table-toolbar">
      <div class="row table-toolbar-left">
        ${label}
        <span class="muted">Showing ${from}-${to} of ${total}</span>
      </div>
      <div class="row table-toolbar-right">
        <button type="button" data-page-prev="${escapeHtml(key)}" ${prevDisabled}>Prev</button>
        <button type="button" data-page-next="${escapeHtml(key)}" ${nextDisabled}>Next</button>
      </div>
    </div>
  `;
}

function parseLeadingPrice(value) {
  const text = String(value || "");
  const match = text.match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const parsed = Number(match[1].replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeSortValue(value) {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value ? 1 : 0;
  const text = String(value).trim();
  if (!text) return null;
  if (/^-?\d+(?:[.,]\d+)?$/.test(text)) {
    const numeric = Number(text.replace(",", "."));
    if (Number.isFinite(numeric)) return numeric;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(text) || /t\d{2}:\d{2}/i.test(text)) {
    const ts = Date.parse(text);
    if (!Number.isNaN(ts)) return ts;
  }
  return text.toLocaleLowerCase("tr-TR");
}

function compareSortValues(left, right) {
  const a = normalizeSortValue(left);
  const b = normalizeSortValue(right);
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "tr-TR", { numeric: true, sensitivity: "base" });
}

function sortAndPaginateRows(items, tableKey, sortAccessors, fallbackSortBy, fallbackSortDir = "asc") {
  const table = getTableState(tableKey);
  if (!sortAccessors[table.sortBy]) {
    table.sortBy = fallbackSortBy;
    table.sortDir = fallbackSortDir;
  }
  const accessor = sortAccessors[table.sortBy] || sortAccessors[fallbackSortBy];
  const dir = table.sortDir === "asc" ? 1 : -1;
  const sorted = [...items].sort((left, right) => {
    const diff = compareSortValues(accessor(left), accessor(right));
    if (diff !== 0) return diff * dir;
    const leftId = String(left?.id || left?.cpoKey || left?.tenantId || "");
    const rightId = String(right?.id || right?.cpoKey || right?.tenantId || "");
    return leftId.localeCompare(rightId, "tr-TR", { numeric: true, sensitivity: "base" });
  });

  const total = sorted.length;
  const limit = Math.max(1, Math.floor(Number(table.limit) || 50));
  let offset = Math.max(0, Math.floor(Number(table.offset) || 0));
  if (offset >= total && total > 0) {
    offset = Math.floor((total - 1) / limit) * limit;
    table.offset = offset;
  }

  return {
    items: sorted.slice(offset, offset + limit),
    page: {
      total,
      limit,
      offset,
    },
  };
}

function truncateText(value, max = 120) {
  const text = String(value || "");
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + "…";
}

function extractXHandle(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let handle = raw.replace(/^@/, "");

  try {
    if (handle.includes("x.com/") || handle.includes("twitter.com/")) {
      const withProtocol = /^https?:\/\//i.test(handle) ? handle : `https://${handle}`;
      const url = new URL(withProtocol);
      const seg = url.pathname.split("/").filter(Boolean)[0] || "";
      if (seg) handle = seg;
    }
  } catch {
    // ignore parsing errors
  }

  handle = handle.replace(/[^A-Za-z0-9_]/g, "");
  return handle.toLowerCase();
}

function normalizeText(value) {
  return String(value || "").toLowerCase();
}

function extractCitationIds(content) {
  const matches = String(content || "").toUpperCase().match(/\[(A\d+)\]/g) ?? [];
  return new Set(matches.map((match) => match.replace(/[\[\]]/g, "")));
}

function escapeRegex(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractContextSnippet(content, probes, radius = 200) {
  const source = String(content || "").replace(/\s+/g, " ").trim();
  if (!source) return "";
  const normalizedSource = source.toLowerCase();
  const normalizedProbes = probes.map((probe) => String(probe || "").trim().toLowerCase()).filter(Boolean);

  for (const probe of normalizedProbes) {
    const at = normalizedSource.indexOf(probe);
    if (at >= 0) {
      const start = Math.max(0, at - radius);
      const end = Math.min(source.length, at + probe.length + radius);
      const prefix = start > 0 ? "..." : "";
      const suffix = end < source.length ? "..." : "";
      return `${prefix}${source.slice(start, end)}${suffix}`;
    }
  }

  if (source.length <= radius * 2) {
    return source;
  }
  return `${source.slice(0, radius * 2)}...`;
}

function emphasizeProbes(content, probes) {
  let rendered = escapeHtml(content);
  for (const probe of probes.map((value) => String(value || "").trim()).filter(Boolean)) {
    const pattern = new RegExp(escapeRegex(probe), "ig");
    rendered = rendered.replace(pattern, (value) => `<mark>${value}</mark>`);
  }
  return rendered;
}

function renderInlineMarkdown(value) {
  const escaped = escapeHtml(value);
  return escaped.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_all, label, href) => {
    const safeLabel = escapeHtml(label);
    const safeHref = escapeHtml(href);
    return `<a href="${safeHref}" target="_blank" rel="noreferrer">${safeLabel}</a>`;
  });
}

function renderMarkdownLite(markdown) {
  const lines = String(markdown || "").replaceAll("\r", "").split("\n");
  const chunks = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      chunks.push("</ul>");
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }

    if (line.startsWith("### ")) {
      closeList();
      chunks.push(`<h4>${renderInlineMarkdown(line.slice(4))}</h4>`);
      continue;
    }
    if (line.startsWith("## ")) {
      closeList();
      chunks.push(`<h3>${renderInlineMarkdown(line.slice(3))}</h3>`);
      continue;
    }
    if (line.startsWith("# ")) {
      closeList();
      chunks.push(`<h2>${renderInlineMarkdown(line.slice(2))}</h2>`);
      continue;
    }
    if (line.startsWith("- ")) {
      if (!inList) {
        chunks.push("<ul>");
        inList = true;
      }
      chunks.push(`<li>${renderInlineMarkdown(line.slice(2))}</li>`);
      continue;
    }

    closeList();
    chunks.push(`<p>${renderInlineMarkdown(line)}</p>`);
  }

  closeList();
  return chunks.join("") || "<p>No markdown content.</p>";
}

function computeArticleTrace(article, variant) {
  const citationId = String(article?.citation_id || "").trim().toUpperCase();
  const markdownCitations = extractCitationIds(variant?.content_markdown);
  const textCitations = extractCitationIds(variant?.content_text);
  if (/^A\d+$/.test(citationId)) {
    const markdownHit = markdownCitations.has(citationId);
    const textHit = textCitations.has(citationId);
    return {
      citationId,
      markdownHit,
      textHit,
      anyHit: markdownHit || textHit,
    };
  }

  const markdown = normalizeText(variant?.content_markdown);
  const text = normalizeText(variant?.content_text);
  const articleUrl = normalizeText(article?.url);
  const title = normalizeText(article?.title);
  const titleProbe = title.length > 52 ? title.slice(0, 52) : title;

  const markdownHit = Boolean((articleUrl && markdown.includes(articleUrl)) || (titleProbe && markdown.includes(titleProbe)));
  const textHit = Boolean((articleUrl && text.includes(articleUrl)) || (titleProbe && text.includes(titleProbe)));

  return {
    citationId: null,
    markdownHit,
    textHit,
    anyHit: markdownHit || textHit,
  };
}

function parseTsMs(value) {
  const parsed = new Date(String(value || ""));
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

function renderJsonPre(value) {
  return `<pre>${escapeHtml(JSON.stringify(value ?? null, null, 2))}</pre>`;
}

function extractVersionPayload(version) {
  return {
    headline: version?.headline || "",
    content_markdown: version?.content_markdown || "",
    content_text: version?.content_text || "",
    tone: version?.tone || "",
    context_level: version?.context_level || "",
    citation_validation: version?.citation_validation || null,
  };
}

function deriveTransactionEvents(doc, version) {
  const audit = Array.isArray(doc?.audit) ? doc.audit : [];
  const versionTs = parseTsMs(version?.at);
  const action = String(version?.action || "").toLowerCase();
  const actor = String(version?.actor || "").toLowerCase();
  const note = String(version?.note || "").toLowerCase();

  const matched = audit.filter((event) => {
    const eventAction = String(event?.action || "").toLowerCase();
    const eventActor = String(event?.actor || "").toLowerCase();
    const eventNote = String(event?.note || "").toLowerCase();
    const eventTs = parseTsMs(event?.at);

    const nearInTime = versionTs != null && eventTs != null && Math.abs(eventTs - versionTs) <= 20 * 60 * 1000;
    const actionMatch = action && (eventAction.includes(action) || action.includes(eventAction));
    const actorMatch = actor && eventActor && actor === eventActor;
    const noteMatch = note && eventNote && (eventNote.includes(note) || note.includes(eventNote));

    return nearInTime || actionMatch || actorMatch || noteMatch;
  });

  if (matched.length) {
    return matched.sort((a, b) => String(b.at || "").localeCompare(String(a.at || ""))).slice(0, 40);
  }

  return audit.slice(-20).reverse();
}

function deriveIntegrationLogs(logs, version) {
  const rows = Array.isArray(logs) ? logs : [];
  const versionTs = parseTsMs(version?.at);
  const action = String(version?.action || "").toLowerCase();
  const note = String(version?.note || "").toLowerCase();
  const language = String(version?.language || "").toLowerCase();

  const filtered = rows.filter((row) => {
    const rowTs = parseTsMs(row?.ts);
    const payloadProbe = row?.payloadJson && typeof row.payloadJson === "object" ? JSON.stringify(row.payloadJson) : String(row?.payloadJson || "");
    const probe = `${String(row?.step || "")} ${String(row?.message || "")} ${payloadProbe}`.toLowerCase();

    const nearInTime = versionTs != null && rowTs != null && Math.abs(rowTs - versionTs) <= 45 * 60 * 1000;
    const actionMatch = action && probe.includes(action);
    const noteMatch = note && probe.includes(note);
    const langMatch = language && probe.includes(language);
    return nearInTime || actionMatch || noteMatch || langMatch;
  });

  const result = filtered.length ? filtered : rows;
  return result
    .slice()
    .sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")))
    .slice(0, 120);
}

async function getPipelineLogsForRun(runId) {
  if (!runId) return [];
  if (Array.isArray(state.runLogsCache[runId])) {
    return state.runLogsCache[runId];
  }
  const page = await fetchJson(`/pipeline/runs/${encodeURIComponent(runId)}/logs/page?limit=600&offset=0`);
  const items = Array.isArray(page?.items) ? page.items : [];
  state.runLogsCache[runId] = items;
  return items;
}

function renderNewsletterDocs(rows, page) {
  const root = document.getElementById("newsletterDocs");
  if (!root) return;
  if (!rows?.length) {
    root.innerHTML = "<p>No newsletter documents</p>";
    return;
  }

  const tableKey = "newsletterDocs";

  root.innerHTML = `
    <div class="table newsletter-docs-table">
      <table>
        <tr>
          <th></th>
          <th>id</th>
          <th>status</th>
          <th data-sort="post_date" class="th-sort">post date${sortArrow(tableKey, "post_date")}</th>
          <th data-sort="updated_at" class="th-sort">updated${sortArrow(tableKey, "updated_at")}</th>
        </tr>
        ${rows
          .map((item) => {
            const selected = item.id === state.selectedNewsletterDocId;
            return `<tr class="${selected ? "selected" : ""}">
              <td><button data-select-doc="${escapeHtml(item.id)}">${selected ? "Selected" : "Open"}</button></td>
              <td title="${escapeHtml(item.id)}"><code>${escapeHtml(item.id.slice(0, 12))}...</code></td>
              <td><span class="status-chip status-${escapeHtml(item.status)}">${escapeHtml(item.status)}</span></td>
              <td>${escapeHtml(item.post_date)}</td>
              <td>${escapeHtml(formatDateTime(item.updated_at))}</td>
            </tr>`;
          })
          .join("")}
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      const defaultDir = column === "post_date" ? "desc" : "desc";
      setTableSort(tableKey, column, defaultDir);
      await refreshNewsletter();
    });
  });

  root.querySelectorAll("button[data-select-doc]").forEach((button) => {
    button.addEventListener("click", async () => {
      const docId = button.getAttribute("data-select-doc");
      if (!docId) return;
      state.selectedNewsletterDocId = docId;
      const doc = await fetchJson(`/newsletter/documents/${encodeURIComponent(docId)}`);
      state.selectedNewsletterDoc = doc;
      renderNewsletterDocs(rows, page);
      renderNewsletterEditor(doc);
      await refreshVersionStudio();
    });
  });

  const pagerTarget = root.querySelector(".table");
  if (pagerTarget) {
    pagerTarget.insertAdjacentHTML("beforebegin", renderPager(tableKey, page, { label: "Newsletter documents" }));
    root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const tableState = getTableState(tableKey);
        setTableOffset(tableKey, tableState.offset - tableState.limit);
        await refreshNewsletter();
      });
    });
    root.querySelectorAll("button[data-page-next]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const tableState = getTableState(tableKey);
        setTableOffset(tableKey, tableState.offset + tableState.limit);
        await refreshNewsletter();
      });
    });
  }
}

function renderCards(containerId, cards) {
  const root = document.getElementById(containerId);
  root.innerHTML = cards.map((card) => `<div class=\"card\"><strong>${card.label}</strong><div>${card.value}</div></div>`).join("");
}

let articleChart;
let runChart;

function renderCharts(metrics) {
  const articleCanvas = document.getElementById("articlesChart");
  const runCanvas = document.getElementById("runsChart");
  if (typeof Chart === "undefined") {
    document.getElementById("recoveryMetrics").innerHTML = "<p>Chart.js unavailable. Metrics charts are disabled.</p>";
    return;
  }

  if (articleChart) articleChart.destroy();
  if (runChart) runChart.destroy();

  articleChart = new Chart(articleCanvas, {
    type: "line",
    data: {
      labels: metrics.articlesByDay.map((row) => row.label),
      datasets: [{ label: "Articles/day", data: metrics.articlesByDay.map((row) => row.value), borderColor: "#176f5a" }],
    },
  });

  runChart = new Chart(runCanvas, {
    type: "bar",
    data: {
      labels: metrics.runsByDay.map((row) => row.label),
      datasets: [
        { label: "Success", data: metrics.runsByDay.map((row) => row.success), backgroundColor: "#2aa67d" },
        { label: "Failed", data: metrics.runsByDay.map((row) => row.failed), backgroundColor: "#c04b58" },
      ],
    },
  });

  document.getElementById("recoveryMetrics").innerHTML = `
    <div class="cards">
      <div class="card"><strong>Recovered steps</strong><div>${metrics.recovery?.recoveredSteps ?? 0}</div></div>
      <div class="card"><strong>Failed steps</strong><div>${metrics.recovery?.failedSteps ?? 0}</div></div>
      <div class="card"><strong>Retry attempts</strong><div>${metrics.recovery?.totalRetryAttempts ?? 0}</div></div>
    </div>
  `;
}

async function refreshOverview() {
  const runsTable = getTableState("runs");
  const runsQuery = new URLSearchParams({
    limit: String(runsTable.limit),
    offset: String(runsTable.offset),
    sortBy: String(runsTable.sortBy || "startedAt"),
    sortDir: String(runsTable.sortDir || "desc"),
  });

  const [stats, latestPost, runs] = await Promise.all([
    fetchJson("/stats"),
    fetchJson("/posts/latest"),
    fetchJson(`/pipeline/runs/page?${runsQuery.toString()}`),
  ]);

  renderCards("statsCards", [
    { label: "Sources", value: stats.sources },
    { label: "Articles", value: stats.articles },
    { label: "Runs", value: stats.runs },
    { label: "Duplicates", value: stats.duplicates },
  ]);

  document.getElementById("latestPost").textContent = latestPost
    ? `${latestPost.headline}\n\n${latestPost.contentMarkdown}`
    : "No daily post yet.";

  renderRunsTable(runs);
}

function renderRunsTable(page) {
  const root = document.getElementById("runsTable");
  if (!root) return;

  const tableKey = "runs";
  const items = Array.isArray(page?.items) ? page.items : [];
  if (!items.length) {
    root.innerHTML = "<p class=\"muted\">No pipeline runs yet.</p>";
    return;
  }

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "Pipeline runs" })}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th>runId</th>
            <th data-sort="status" class="th-sort">status${sortArrow(tableKey, "status")}</th>
            <th data-sort="startedAt" class="th-sort">started${sortArrow(tableKey, "startedAt")}</th>
            <th data-sort="finishedAt" class="th-sort">finished${sortArrow(tableKey, "finishedAt")}</th>
            <th>duration</th>
            <th>items</th>
            <th>errors</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((row) => {
            const summary = row.summaryJson || {};
            const ingested = summary.itemsIngested ?? summary.items_ingested ?? "";
            const errors = summary.errorsCount ?? summary.errors_count ?? "";
            const startedAt = row.startedAt ? formatDateTime(row.startedAt) : "";
            const finishedAt = row.finishedAt ? formatDateTime(row.finishedAt) : "";
            const durationMs = row.finishedAt && row.startedAt ? (new Date(row.finishedAt).getTime() - new Date(row.startedAt).getTime()) : null;
            const duration = durationMs != null && Number.isFinite(durationMs) ? `${Math.round(durationMs / 100) / 10}s` : "";
            return `
              <tr>
                <td class="mono"><code>${escapeHtml(String(row.id || "").slice(0, 12))}...</code></td>
                <td><span class="status-chip status-${escapeHtml(String(row.status || ""))}">${escapeHtml(String(row.status || ""))}</span></td>
                <td>${escapeHtml(startedAt)}</td>
                <td>${escapeHtml(finishedAt)}</td>
                <td class="mono">${escapeHtml(duration)}</td>
                <td class="mono">${escapeHtml(String(ingested))}</td>
                <td class="mono">${escapeHtml(String(errors))}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      const defaultDir = column === "status" ? "asc" : "desc";
      setTableSort(tableKey, column, defaultDir);
      await refreshOverview();
    });
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const table = getTableState(tableKey);
      setTableOffset(tableKey, table.offset - table.limit);
      await refreshOverview();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const table = getTableState(tableKey);
      setTableOffset(tableKey, table.offset + table.limit);
      await refreshOverview();
    });
  });
}

function populateSourceForm(source) {
  if (!source) return;
  document.getElementById("sourceIdInput").value = String(source.id ?? "");
  document.getElementById("sourceTypeInput").value = String(source.sourceType || "rss");
  document.getElementById("sourcePriorityInput").value = String(source.priority ?? 100);
  document.getElementById("sourceNameInput").value = String(source.name || "");
  document.getElementById("sourcePollingInput").value = String(source.pollingMinutes ?? 1440);
  document.getElementById("sourceEnabledInput").value = source.enabled ? "true" : "false";
  document.getElementById("sourceTagsInput").value = JSON.stringify(source.tagsJson ?? [], null, 2);
  document.getElementById("sourceConfigInput").value = JSON.stringify(source.configJson ?? {}, null, 2);
  const authUpdate = document.getElementById("sourceAuthUpdateInput");
  if (authUpdate) authUpdate.checked = false;
  // Auth payloads are never returned by API; keep null unless user explicitly updates.
  document.getElementById("sourceAuthInput").value = "null";
}

async function updateSourcePriority(sourceId, nextPriority) {
  await fetchJson(`/sources/${encodeURIComponent(sourceId)}`, {
    method: "PUT",
    body: JSON.stringify({ priority: nextPriority }),
  });
  await refreshSources();
}

function renderSourcesTable(rows, page) {
  const root = document.getElementById("sourcesTable");
  if (!root) return;
  if (!rows || !rows.length) {
    root.innerHTML = "<p>No sources</p>";
    return;
  }

  const tableKey = "sources";

  const head = `
    <thead>
      <tr>
        <th data-sort="priority" class="th-sort">priority${sortArrow(tableKey, "priority")}</th>
        <th data-sort="id" class="th-sort">id${sortArrow(tableKey, "id")}</th>
        <th data-sort="sourceType" class="th-sort">type${sortArrow(tableKey, "sourceType")}</th>
        <th data-sort="enabled" class="th-sort">enabled${sortArrow(tableKey, "enabled")}</th>
        <th data-sort="name" class="th-sort">name${sortArrow(tableKey, "name")}</th>
        <th data-sort="pollingMinutes" class="th-sort">polling${sortArrow(tableKey, "pollingMinutes")}</th>
        <th data-sort="lastFetchedAt" class="th-sort">last fetched${sortArrow(tableKey, "lastFetchedAt")}</th>
        <th>success</th>
        <th>warn</th>
        <th>errors</th>
        <th>signal+</th>
        <th>signal-</th>
        <th>actions</th>
      </tr>
    </thead>
  `;

  const body = rows
    .map((source) => {
      const priority = Number(source.priority ?? 100);
      const enabledChip = `<span class="status-chip ${source.enabled ? "status-authorized" : "status-deleted"}">${source.enabled ? "enabled" : "disabled"}</span>`;
      const successRate = source.successRate == null ? "" : `${Math.round(Number(source.successRate) * 100)}%`;
      const lastFetched = source.lastFetchedAt ? formatDateTime(source.lastFetchedAt) : "";
      const safeName = escapeHtml(source.name ?? "");
      const safeType = escapeHtml(source.sourceType ?? "");
      const authBadge = source.authConfigured ? `<span class="nl-badge">auth</span>` : "";
      const lastError = source.lastError ? `<div class="muted">${escapeHtml(truncateText(source.lastError, 120))}</div>` : "";

      return `
        <tr>
          <td class="mono">${priority}</td>
          <td class="mono">${source.id}</td>
          <td>${safeType}</td>
          <td>${enabledChip}</td>
          <td>
            <strong>${safeName}</strong>
            ${authBadge}
            ${lastError}
          </td>
          <td class="mono">${escapeHtml(String(source.pollingMinutes ?? ""))}</td>
          <td>${escapeHtml(lastFetched)}</td>
          <td class="mono">${escapeHtml(successRate)}</td>
          <td class="mono">${escapeHtml(String(source.warningCount ?? ""))}</td>
          <td class="mono">${escapeHtml(String(source.errorCount ?? ""))}</td>
          <td class="mono">${escapeHtml(String(source.signalAcceptedCount ?? ""))}</td>
          <td class="mono">${escapeHtml(String(source.signalRejectedCount ?? ""))}</td>
          <td>
            <div class="row table-actions">
              <button type="button" data-source-action="prio-up" data-source-id="${source.id}" title="Increase priority">▲</button>
              <button type="button" data-source-action="prio-down" data-source-id="${source.id}" title="Decrease priority">▼</button>
              <button type="button" data-source-action="edit" data-source-id="${source.id}">Edit</button>
              <button type="button" data-source-action="toggle" data-source-id="${source.id}">${source.enabled ? "Disable" : "Enable"}</button>
              <button type="button" data-source-action="delete" data-source-id="${source.id}" class="danger">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  root.innerHTML = `${renderPager(tableKey, page, { label: "Sources" })}<div class="table"><table>${head}<tbody>${body}</tbody></table></div>`;

  const table = root.querySelector("table");
  table.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      const defaultDir = column === "priority" ? "asc" : column === "lastFetchedAt" ? "desc" : "asc";
      setTableSort(tableKey, column, defaultDir);
      await refreshSources();
    });
  });

  table.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-source-action]");
    if (!button) return;
    const action = button.dataset.sourceAction;
    const sourceId = Number(button.dataset.sourceId);
    const source = state.sourcesCache.find((row) => Number(row.id) === sourceId);
    if (!source) return;

    if (action === "edit") {
      populateSourceForm(source);
      return;
    }

    if (action === "prio-up" || action === "prio-down") {
      const delta = action === "prio-up" ? -10 : 10;
      const next = Math.max(0, Number(source.priority ?? 100) + delta);
      await updateSourcePriority(sourceId, next);
      return;
    }

    if (action === "toggle") {
      const enabled = source.enabled ? "false" : "true";
      await fetchJson(`/sources/${encodeURIComponent(sourceId)}/toggle?enabled=${encodeURIComponent(enabled)}`, {
        method: "POST",
      });
      await refreshSources();
      return;
    }

    if (action === "delete") {
      if (!window.confirm(`Delete source ${source.name}?`)) return;
      await fetchJson(`/sources/${encodeURIComponent(sourceId)}`, { method: "DELETE" });
      await refreshSources();
    }
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset - tableState.limit);
      await refreshSources();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset + tableState.limit);
      await refreshSources();
    });
  });
}

async function refreshSources() {
  const tableKey = "sources";
  const table = getTableState(tableKey);
  const query = new URLSearchParams({
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "priority"),
    sortDir: String(table.sortDir || "asc"),
  });
  const page = await fetchJson(`/sources/page?${query.toString()}`);
  const sources = Array.isArray(page?.items) ? page.items : [];
  const sourceIds = sources.map((source) => Number(source.id)).filter((id) => Number.isFinite(id));
  const healthQuery = new URLSearchParams({ window: "100" });
  if (sourceIds.length) healthQuery.set("sourceIds", sourceIds.join(","));
  const health = await fetchJson(`/sources/health?${healthQuery.toString()}`);

  const healthBySource = new Map((health || []).map((row) => [row.sourceId, row]));
  const rows = sources.map((source) => {
    const sourceHealth = healthBySource.get(source.id) || {};
    return {
      ...source,
      successCount: sourceHealth.successCount ?? null,
      errorCount: sourceHealth.errorCount ?? null,
      warningCount: sourceHealth.warningCount ?? null,
      signalAcceptedCount: sourceHealth.signalAcceptedCount ?? null,
      signalRejectedCount: sourceHealth.signalRejectedCount ?? null,
      successRate: sourceHealth.successRate ?? null,
      lastError: sourceHealth.lastError ?? null,
    };
  });
  state.sourcesCache = rows;
  renderSourcesTable(rows, page);
}

function populateXUserForm(source) {
  if (!source) return;
  const config = source.configJson ?? {};
  const handle = extractXHandle(String(config.handle ?? ""));
  const limit = clampNumber(config.limit ?? 10, 1, 100);

  document.getElementById("xSourceIdInput").value = String(source.id ?? "");
  document.getElementById("xSourcePriorityInput").value = String(source.priority ?? 50);
  document.getElementById("xSourceEnabledInput").value = source.enabled ? "true" : "false";
  document.getElementById("xSourceNameInput").value = String(source.name ?? "");
  document.getElementById("xHandleInput").value = handle;
  document.getElementById("xLimitInput").value = String(limit);
  document.getElementById("xPollingInput").value = String(source.pollingMinutes ?? 60);
  document.getElementById("xTagsInput").value = JSON.stringify(source.tagsJson ?? [], null, 2);
}

function renderXUsersTable(rows, page) {
  const root = document.getElementById("xUsersTable");
  if (!root) return;
  if (!rows || !rows.length) {
    root.innerHTML = "<p>No X users configured.</p>";
    return;
  }

  const tableKey = "xusers";

  const head = `
    <thead>
      <tr>
        <th data-sort="priority" class="th-sort">priority${sortArrow(tableKey, "priority")}</th>
        <th data-sort="id" class="th-sort">id${sortArrow(tableKey, "id")}</th>
        <th data-sort="enabled" class="th-sort">enabled${sortArrow(tableKey, "enabled")}</th>
        <th data-sort="name" class="th-sort">name${sortArrow(tableKey, "name")}</th>
        <th>handle</th>
        <th>limit</th>
        <th data-sort="pollingMinutes" class="th-sort">polling${sortArrow(tableKey, "pollingMinutes")}</th>
        <th data-sort="lastFetchedAt" class="th-sort">last fetched${sortArrow(tableKey, "lastFetchedAt")}</th>
        <th>actions</th>
      </tr>
    </thead>
  `;

  const body = rows
    .map((source) => {
      const config = source.configJson ?? {};
      const handle = escapeHtml(String(config.handle ?? "").trim().replace(/^@/, ""));
      const limit = escapeHtml(String(config.limit ?? ""));
      const lastFetched = source.lastFetchedAt ? escapeHtml(formatDateTime(source.lastFetchedAt)) : "";
      const enabledChip = `<span class="status-chip ${source.enabled ? "status-authorized" : "status-deleted"}">${source.enabled ? "enabled" : "disabled"}</span>`;
      return `
        <tr>
          <td class="mono">${escapeHtml(String(source.priority ?? 50))}</td>
          <td class="mono">${escapeHtml(String(source.id))}</td>
          <td>${enabledChip}</td>
          <td><strong>${escapeHtml(source.name ?? "")}</strong></td>
          <td class="mono">@${handle}</td>
          <td class="mono">${limit}</td>
          <td class="mono">${escapeHtml(String(source.pollingMinutes ?? ""))}</td>
          <td>${lastFetched}</td>
          <td>
            <div class="row table-actions">
              <button type="button" data-x-action="prio-up" data-x-id="${source.id}" title="Increase priority">▲</button>
              <button type="button" data-x-action="prio-down" data-x-id="${source.id}" title="Decrease priority">▼</button>
              <button type="button" data-x-action="edit" data-x-id="${source.id}">Edit</button>
              <button type="button" data-x-action="toggle" data-x-id="${source.id}">${source.enabled ? "Disable" : "Enable"}</button>
              <button type="button" data-x-action="delete" data-x-id="${source.id}" class="danger">Delete</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");

  root.innerHTML = `${renderPager(tableKey, page, { label: "X user sources" })}<div class="table"><table>${head}<tbody>${body}</tbody></table></div>`;

  const table = root.querySelector("table");
  table.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      const defaultDir = column === "priority" ? "asc" : column === "lastFetchedAt" ? "desc" : "asc";
      setTableSort(tableKey, column, defaultDir);
      await refreshXUsers();
    });
  });
  table.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-x-action]");
    if (!button) return;
    const action = button.dataset.xAction;
    const sourceId = Number(button.dataset.xId);
    const source = state.xUsersCache.find((row) => Number(row.id) === sourceId);
    if (!source) return;

    if (action === "edit") {
      populateXUserForm(source);
      return;
    }

    if (action === "prio-up" || action === "prio-down") {
      const delta = action === "prio-up" ? -10 : 10;
      const next = Math.max(0, Number(source.priority ?? 50) + delta);
      await fetchJson(`/sources/${encodeURIComponent(sourceId)}`, {
        method: "PUT",
        body: JSON.stringify({ priority: next }),
      });
      await Promise.all([refreshXUsers(), refreshSources()]);
      return;
    }

    if (action === "toggle") {
      const enabled = source.enabled ? "false" : "true";
      await fetchJson(`/sources/${encodeURIComponent(sourceId)}/toggle?enabled=${encodeURIComponent(enabled)}`, {
        method: "POST",
      });
      await Promise.all([refreshXUsers(), refreshSources()]);
      return;
    }

    if (action === "delete") {
      if (!window.confirm(`Delete X user source ${source.name}?`)) return;
      await fetchJson(`/sources/${encodeURIComponent(sourceId)}`, { method: "DELETE" });
      await Promise.all([refreshXUsers(), refreshSources()]);
    }
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset - tableState.limit);
      await refreshXUsers();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset + tableState.limit);
      await refreshXUsers();
    });
  });
}

async function refreshXUsers() {
  const tableKey = "xusers";
  const table = getTableState(tableKey);
  const query = new URLSearchParams({
    sourceType: "x",
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "priority"),
    sortDir: String(table.sortDir || "asc"),
  });
  const page = await fetchJson(`/sources/page?${query.toString()}`);
  const rows = Array.isArray(page?.items) ? page.items : [];
  state.xUsersCache = rows;
  renderXUsersTable(rows, page);
}

function renderXPreview(data) {
  const root = document.getElementById("xPreviewOutput");
  if (!root) return;
  if (!data) {
    root.innerHTML = "";
    return;
  }

  const configured = data.configured?.twitterBearerToken ? "configured" : "unconfigured";
  const warnings = (data.warnings || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  const errors = (data.errors || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");

  const clusters = data.dedup?.clusters || [];
  const clusterById = new Map(clusters.map((cluster) => [cluster.clusterId, cluster]));
  const items = data.items || [];

  const rows = items
    .map((item, index) => {
      const dedup = item.dedup || {};
      const cluster = clusterById.get(dedup.clusterId);
      const reasons = cluster ? cluster.reasons.join(", ") : "";
      const publishedAt = item.publishedAt ? formatDateTime(item.publishedAt) : "";
      const title = escapeHtml(truncateText(item.summary || item.title || "", 160));
      const url = escapeHtml(item.url || "");
      const handle = escapeHtml(item.handle || "");
      const clusterId = escapeHtml(dedup.clusterId || "");
      const primaryFlag = dedup.isPrimary ? "<span class=\"nl-badge\">primary</span>" : "<span class=\"nl-badge\">dup</span>";
      const dupe = cluster && cluster.memberIndexes.length > 1 ? "dupe-row" : "";

      return `
        <tr class="${dupe}">
          <td class="mono">${clusterId}</td>
          <td>${primaryFlag}</td>
          <td>${escapeHtml(publishedAt)}</td>
          <td class="mono">@${handle}</td>
          <td><a href="${url}" target="_blank" rel="noreferrer">${title}</a></td>
          <td class="mono">${escapeHtml(reasons)}</td>
        </tr>
      `;
    })
    .join("");

  const summary = `
    <div class="cards x-preview-cards">
      <div class="card">
        <strong>X API</strong>
        <div>${escapeHtml(configured)}</div>
      </div>
      <div class="card">
        <strong>Sources</strong>
        <div>${escapeHtml(String((data.sources || []).length))}</div>
      </div>
      <div class="card">
        <strong>Fetched</strong>
        <div>${escapeHtml(String(data.fetchedCount ?? 0))}</div>
      </div>
      <div class="card">
        <strong>Returned</strong>
        <div>${escapeHtml(String(data.returnedCount ?? 0))}</div>
      </div>
      <div class="card">
        <strong>Duplicates</strong>
        <div>${escapeHtml(String(data.dedup?.duplicatesCount ?? 0))}</div>
      </div>
    </div>
  `;

  const warningBlock = warnings ? `<details open class="x-preview-alert warn"><summary>Warnings</summary><ul>${warnings}</ul></details>` : "";
  const errorBlock = errors ? `<details open class="x-preview-alert error"><summary>Errors</summary><ul>${errors}</ul></details>` : "";

  const table = items.length
    ? `<div class="table"><table>
        <thead>
          <tr>
            <th>cluster</th>
            <th>role</th>
            <th>published</th>
            <th>handle</th>
            <th>post</th>
            <th>dedup reasons</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table></div>`
    : "<p>No posts fetched.</p>";

  root.innerHTML = `${summary}${warningBlock}${errorBlock}${table}`;
}

async function ensureTaxonomyPacksLoaded() {
  if (state.taxonomyPacks.length) {
    return;
  }
  const payload = await fetchJson("/taxonomy/packs");
  const groups = Array.isArray(payload?.groups) ? payload.groups : [];
  state.taxonomyGroups = groups;
  state.taxonomyPacks = groups.flatMap((group) => {
    const packs = Array.isArray(group?.packs) ? group.packs : [];
    return packs.map((pack) => ({
      id: String(pack?.id || ""),
      label: String(pack?.label || ""),
      groupLabel: String(group?.label || ""),
    }));
  }).filter((pack) => pack.id);
}

function renderNewsTrendPackOptions() {
  const select = document.getElementById("newsTrendPackInput");
  if (!select) return;
  const current = String(select.value || "");
  const options = [`<option value="">all</option>`];
  for (const pack of state.taxonomyPacks) {
    options.push(`<option value="${escapeHtml(pack.id)}">${escapeHtml(`${pack.groupLabel}: ${pack.label}`)}</option>`);
  }
  select.innerHTML = options.join("");
  if (current) {
    select.value = current;
  }
}

function renderSourceSignalPreview(payload) {
  const root = document.getElementById("sourceTestOutput");
  if (!root) return;
  if (!payload) {
    root.innerHTML = "";
    return;
  }

  const items = Array.isArray(payload.items) ? payload.items : [];
  const warnings = (payload.warnings || []).map((item) => `<li>${escapeHtml(String(item))}</li>`).join("");
  const errors = (payload.errors || []).map((item) => `<li>${escapeHtml(String(item))}</li>`).join("");

  const summary = `
    <div class="cards x-preview-cards">
      <div class="card"><strong>Source</strong><div>${escapeHtml(String(payload.sourceName || "-"))}</div></div>
      <div class="card"><strong>Type</strong><div>${escapeHtml(String(payload.sourceType || "-"))}</div></div>
      <div class="card"><strong>Fetched</strong><div>${escapeHtml(String(payload.fetchedCount ?? 0))}</div></div>
      <div class="card"><strong>Accepted</strong><div>${escapeHtml(String(payload.acceptedCount ?? 0))}</div></div>
      <div class="card"><strong>Rejected</strong><div>${escapeHtml(String(payload.rejectedCount ?? 0))}</div></div>
    </div>
  `;

  const warningBlock = warnings ? `<details open class="x-preview-alert warn"><summary>Warnings</summary><ul>${warnings}</ul></details>` : "";
  const errorBlock = errors ? `<details open class="x-preview-alert error"><summary>Errors</summary><ul>${errors}</ul></details>` : "";
  const table = items.length
    ? `<div class="table">
        <table>
          <thead>
            <tr>
              <th>score</th>
              <th>jargon</th>
              <th>2026 trend</th>
              <th>trend pack</th>
              <th>decision</th>
              <th>title</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((item) => `
              <tr class="${item.accepted ? "" : "dupe-row"}">
                <td class="mono">${escapeHtml(String(item.signalScore ?? ""))}</td>
                <td class="mono">${escapeHtml(String(item.jargonScore ?? ""))}</td>
                <td>${item.is2026Trend ? "<span class=\"nl-badge\">true</span>" : "<span class=\"muted\">false</span>"}</td>
                <td class="mono">${escapeHtml(String(item.trendPack || "-"))}</td>
                <td>${item.accepted ? "<span class=\"nl-badge\">accepted</span>" : `<span class="status-chip status-deleted">${escapeHtml(String(item.skipReason || "rejected"))}</span>`}</td>
                <td>
                  <div class="title-wrap">
                    <a href="${escapeHtml(String(item.url || "#"))}" target="_blank" rel="noreferrer">${escapeHtml(truncateText(item.title || "Untitled", 110))}</a>
                    <div class="muted small">${escapeHtml(truncateText(item.summary || "", 140))}</div>
                  </div>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>`
    : "<p class=\"muted\">No records returned by connector.</p>";

  root.innerHTML = `${summary}${warningBlock}${errorBlock}${table}`;
}

async function refreshNews() {
  if (!state.taxonomyPacks.length) {
    await ensureTaxonomyPacksLoaded();
    renderNewsTrendPackOptions();
  }

  const tableKey = "news";
  const table = getTableState(tableKey);
  const trendPack = document.getElementById("newsTrendPackInput")?.value?.trim?.() || "";
  const trendFlag = document.getElementById("newsTrendFlagInput")?.value?.trim?.() || "";
  const jargonMin = document.getElementById("newsJargonMinInput")?.value?.trim?.() || "";
  const jargonMax = document.getElementById("newsJargonMaxInput")?.value?.trim?.() || "";

  const query = new URLSearchParams({
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "publishedAt"),
    sortDir: String(table.sortDir || "desc"),
    hideDuplicates: "true",
  });
  if (trendPack) query.set("trendPack", trendPack);
  if (trendFlag) query.set("is2026Trend", trendFlag);
  if (jargonMin) query.set("jargonMin", jargonMin);
  if (jargonMax) query.set("jargonMax", jargonMax);
  const page = await fetchJson(`/articles/page?${query.toString()}`);
  const items = Array.isArray(page.items) ? page.items : [];
  const dedupeResult = dedupeNewsRowsByUrl(items);
  const rows = dedupeResult.rows;
  const pageView = {
    ...page,
    hiddenDuplicatesOnPage: dedupeResult.removed,
    sourcePageItems: items.length,
  };

  if (!rows.length) {
    renderArticlesTable(rows, pageView);
    hideNewsDetailModal();
    state.selectedArticleId = null;
    const articleIdInput = document.getElementById("newsArticleIdInput");
    if (articleIdInput) articleIdInput.value = "";
    return;
  }

  const candidate = state.selectedArticleId && rows.some((row) => Number(row.id) === Number(state.selectedArticleId))
    ? Number(state.selectedArticleId)
    : Number(rows[0].id);
  state.selectedArticleId = candidate;
  const articleIdInput = document.getElementById("newsArticleIdInput");
  if (articleIdInput) articleIdInput.value = String(candidate);
  renderArticlesTable(rows, pageView);
}

function dedupeNewsRowsByUrl(items) {
  const rows = Array.isArray(items) ? items : [];
  const output = [];
  const seen = new Set();
  let removed = 0;

  for (const row of rows) {
    const normalizedUrl = String(row?.normalizedUrl || "").trim().toLowerCase();
    const rawUrl = String(row?.url || "").trim().toLowerCase();
    const compactUrl = rawUrl ? rawUrl.replace(/[?#].*$/, "") : "";
    const key = normalizedUrl || compactUrl || `id:${String(row?.id || "")}`;
    if (!key) {
      output.push(row);
      continue;
    }
    if (seen.has(key)) {
      removed += 1;
      continue;
    }
    seen.add(key);
    output.push(row);
  }

  return { rows: output, removed };
}

function renderArticlesTable(items, page) {
  const root = document.getElementById("newsTable");
  if (!root) return;
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) {
    root.innerHTML = "<p>No articles</p>";
    return;
  }

  const tableKey = "news";
  const hiddenDuplicatesOnPage = Number(page?.hiddenDuplicatesOnPage || 0);
  const dedupeNote = hiddenDuplicatesOnPage > 0
    ? `<p class="muted small">Hidden duplicate URLs on this page: ${hiddenDuplicatesOnPage}</p>`
    : "";

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "Articles" })}
    ${dedupeNote}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th>id</th>
            <th data-sort="publishedAt" class="th-sort">published${sortArrow(tableKey, "publishedAt")}</th>
            <th data-sort="jargonScore" class="th-sort">jargon${sortArrow(tableKey, "jargonScore")}</th>
            <th data-sort="is2026Trend" class="th-sort">2026 trend${sortArrow(tableKey, "is2026Trend")}</th>
            <th>trend pack</th>
            <th>fullText</th>
            <th>topic</th>
            <th>status</th>
            <th>title</th>
            <th>local llm</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => {
            const selected = Number(row.id) === Number(state.selectedArticleId);
            const publishedAt = row.publishedAt ? formatDateTime(row.publishedAt) : "";
            const status = String(row.status || "");
            const url = String(row.url || "");
            const title = String(row.title || "Untitled");
            const summary = String(row.summary || "");
            const fullTextChars = row.fullText ? Number(String(row.fullText).length) : 0;
            const jargonScore = row.jargonScore == null ? "" : Number(row.jargonScore).toFixed(2);
            const isTrend = Boolean(row.is2026Trend);
            const trendPack = String(row.trendPack || "");
            return `
              <tr class="${selected ? "selected" : ""}">
                <td><button class="nl-link-btn" data-open-article="${escapeHtml(String(row.id))}">${escapeHtml(String(row.id))}</button></td>
                <td>${escapeHtml(publishedAt)}</td>
                <td class="mono">${escapeHtml(jargonScore || "-")}</td>
                <td>${isTrend ? "<span class=\"nl-badge\">true</span>" : "<span class=\"muted\">false</span>"}</td>
                <td class="mono">${escapeHtml(trendPack || "-")}</td>
                <td class="mono">${fullTextChars ? escapeHtml(`${Math.round(fullTextChars / 100) / 10}k`) : "<span class=\"muted\">-</span>"}</td>
                <td>${escapeHtml(String(row.topic || ""))}</td>
                <td><span class="status-chip status-${escapeHtml(status)}">${escapeHtml(status)}</span></td>
                <td>
                  <div class="title-wrap">
                    <a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(truncateText(title, 96))}</a>
                    <div class="muted small">${escapeHtml(truncateText(summary, 140))}</div>
                  </div>
                </td>
                <td><button class="pill-link" data-open-local-llm="${escapeHtml(String(row.id))}">Localize/Chat</button></td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      const defaultDir = column === "publishedAt" || column === "jargonScore" || column === "is2026Trend" ? "desc" : "desc";
      setTableSort(tableKey, column, defaultDir);
      await refreshNews();
    });
  });

  root.querySelectorAll("button[data-open-article]").forEach((button) => {
    button.addEventListener("click", async () => {
      const articleId = Number(button.getAttribute("data-open-article"));
      if (!Number.isFinite(articleId)) return;
      state.selectedArticleId = articleId;
      document.getElementById("newsArticleIdInput").value = String(articleId);
      await showArticleDetail(articleId);
      renderArticlesTable(rows, page);
    });
  });

  root.querySelectorAll("button[data-open-local-llm]").forEach((button) => {
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      const articleId = Number(button.getAttribute("data-open-local-llm"));
      if (!Number.isFinite(articleId)) return;
      await openLocalLlmForArticle(articleId);
    });
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset - tableState.limit);
      await refreshNews();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset + tableState.limit);
      await refreshNews();
    });
  });
}

function showNewsDetailModal() {
  const modal = document.getElementById("newsDetailModal");
  modal?.classList.remove("hidden");
}

function hideNewsDetailModal() {
  const modal = document.getElementById("newsDetailModal");
  const body = document.getElementById("newsDetailModalBody");
  modal?.classList.add("hidden");
  if (body) body.innerHTML = "<p class=\"muted\">Select an article to view full details.</p>";
}

async function showArticleDetail(articleId) {
  const root = document.getElementById("newsDetailModalBody");
  if (!root) return;
  root.innerHTML = "<p class=\"muted\">Loading article...</p>";
  showNewsDetailModal();

  try {
    const payload = await fetchJson(`/articles/${encodeURIComponent(articleId)}`);
    const article = payload.article || {};
    const source = payload.source || {};
    const rawItem = payload.rawItem || null;
    const relatedLinks = Array.isArray(payload.relatedLinks) ? payload.relatedLinks : [];
    const variants = Array.isArray(payload.variants) ? payload.variants : [];
    const extractedFacts = article.extractedFactsJson || {};
    const signals = article.signalsJson || {};
    const retrieval = extractedFacts && typeof extractedFacts === "object" ? extractedFacts.retrieval || null : null;
    const fullText = String(article.fullText || "");
    const fullTextChars = fullText ? fullText.length : 0;
    const jargonScore = article.jargonScore == null ? "-" : Number(article.jargonScore).toFixed(2);
    const trendPack = String(article.trendPack || signals.trendPack || "");
    const is2026Trend = Boolean(article.is2026Trend);
    const signalAccepted = signals.accepted;
    const signalSkipReason = String(signals.skipReason || extractedFacts?.signal?.skip_reason || "").trim();
    const extractionStatus = fullTextChars
      ? `${fullTextChars.toLocaleString()} chars`
      : retrieval?.blocked
        ? `blocked (${retrieval.reason || "unknown"})`
        : "missing (not enriched yet)";
    const enrichButtonLabel = article.fullText ? "Re-extract Full Text" : "Fetch Full Text";

    root.innerHTML = `
      <div class="panel-header">
        <h3>${escapeHtml(article.title || "Untitled")}</h3>
        <div class="panel-actions">
          <button class="pill-link" data-enrich-article="${escapeHtml(String(article.id || ""))}">${escapeHtml(enrichButtonLabel)}</button>
          <button class="pill-link" data-open-local-llm="${escapeHtml(String(article.id || ""))}">Localize/Chat</button>
          <a class="pill-link" href="${escapeHtml(article.url || "#")}" target="_blank" rel="noreferrer">Open</a>
        </div>
      </div>
      <div class="nl-kv">
        <span>articleId</span><code>${escapeHtml(String(article.id || ""))}</code>
        <span>topic</span><span>${escapeHtml(String(article.topic || ""))}</span>
        <span>status</span><span>${escapeHtml(String(article.status || ""))}</span>
        <span>published</span><span>${escapeHtml(formatDateTime(article.publishedAt))}</span>
        <span>source</span><span>${escapeHtml(String(source.name || source.id || ""))}</span>
        <span>sourceType</span><span>${escapeHtml(String(source.sourceType || ""))}</span>
        <span>language</span><span>${escapeHtml(String(article.language || ""))}</span>
        <span>fullText</span><span>${escapeHtml(extractionStatus)}</span>
        <span>jargonScore</span><span>${escapeHtml(jargonScore)}</span>
        <span>is2026Trend</span><span>${is2026Trend ? "true" : "false"}</span>
        <span>trendPack</span><span>${escapeHtml(trendPack || "-")}</span>
        <span>signalDecision</span><span>${signalAccepted === false ? escapeHtml(signalSkipReason || "rejected") : "accepted"}</span>
      </div>

      <div class="news-detail-sections">
        <div class="panel-section news-detail-card">
          <h4>Summary</h4>
          <p>${escapeHtml(article.summary || "")}</p>
        </div>

        <div class="panel-section news-detail-card news-detail-card-wide">
          <div class="row article-text-toolbar">
            <h4>Full Text</h4>
            <span class="muted small">${escapeHtml(extractionStatus)}</span>
          </div>
          ${fullTextChars
            ? `<textarea class="article-textarea" rows="18" readonly>${escapeHtml(fullText)}</textarea>`
            : `<p class="muted">Full text is not available yet. Use <strong>${escapeHtml(enrichButtonLabel)}</strong> to fetch it. If the source blocks scraping, the retrieval reason will appear under Extracted Facts.</p>`
          }
        </div>

        <details class="panel-section news-detail-card">
          <summary>Extracted Facts</summary>
          ${renderJsonPre(article.extractedFactsJson || null)}
        </details>

        <details class="panel-section news-detail-card">
          <summary>Entities</summary>
          ${renderJsonPre(article.entitiesJson || null)}
        </details>

        <details class="panel-section news-detail-card">
          <summary>Signal Metadata</summary>
          ${renderJsonPre(article.signalsJson || null)}
        </details>

        <details class="panel-section news-detail-card">
          <summary>Related Links</summary>
          ${relatedLinks.length ? `<ul>${relatedLinks.map((link) => `<li><a href="${escapeHtml(link.url)}" target="_blank" rel="noreferrer">${escapeHtml(link.title || link.url)}</a></li>`).join("")}</ul>` : "<p class=\"muted\">None</p>"}
        </details>

        <details class="panel-section news-detail-card">
          <summary>Raw Ingested Payload</summary>
          ${rawItem ? renderJsonPre(rawItem.rawPayload) : "<p class=\"muted\">No raw item linked.</p>"}
        </details>

        <details class="panel-section news-detail-card">
          <summary>Variants</summary>
          ${variants.length
            ? `<div class="table"><table>
                <tr><th>uuid</th><th>language</th><th>provider</th><th>updated</th></tr>
                ${variants.map((v) => `<tr>
                  <td><button class="nl-link-btn" data-open-variant="${escapeHtml(String(v.id || ""))}">${escapeHtml(String(v.id || ""))}</button></td>
                  <td>${escapeHtml(String(v.language || ""))}</td>
                  <td>${escapeHtml(String(v.provider || ""))}</td>
                  <td>${escapeHtml(formatDateTime(v.updatedAt))}</td>
                </tr>`).join("")}
              </table></div>`
            : "<p class=\"muted\">No variants.</p>"
          }
        </details>
      </div>
    `;

    root.querySelectorAll("button[data-open-variant]").forEach((button) => {
      button.addEventListener("click", async () => {
        const variantId = button.getAttribute("data-open-variant");
        if (!variantId) return;
        state.selectedTrVariantId = variantId;
        activateTab("news-tr");
        await refreshTurkishNews({ autoSelect: true });
      });
    });

    root.querySelectorAll("button[data-enrich-article]").forEach((button) => {
      button.addEventListener("click", async () => {
        const idRaw = button.getAttribute("data-enrich-article");
        const nextId = idRaw ? Number(idRaw) : null;
        if (!Number.isFinite(nextId)) return;

        const originalLabel = button.textContent;
        button.disabled = true;
        button.textContent = "Fetching...";
        try {
          await fetchJson(`/articles/${encodeURIComponent(nextId)}/enrich`, { method: "POST", body: JSON.stringify({}) });
          await showArticleDetail(nextId);
        } catch (error) {
          alert(`Enrichment failed: ${String(error)}`);
        } finally {
          button.disabled = false;
          button.textContent = originalLabel;
        }
      });
    });

    root.querySelectorAll("button[data-open-local-llm]").forEach((button) => {
      button.addEventListener("click", async () => {
        const nextId = Number(button.getAttribute("data-open-local-llm"));
        if (!Number.isFinite(nextId)) return;
        await openLocalLlmForArticle(nextId);
      });
    });
  } catch (error) {
    root.innerHTML = `<p class="muted">${escapeHtml(String(error))}</p>`;
  }
}

async function refreshTurkishNews(options = {}) {
  const root = document.getElementById("trNewsDetail");
  const searchValue = document.getElementById("trNewsSearchInput")?.value?.trim?.() || "";
  const tableKey = "newsTr";
  const table = getTableState(tableKey);
  const query = new URLSearchParams({
    language: "tr",
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "articlePublishedAt"),
    sortDir: String(table.sortDir || "desc"),
  });
  if (searchValue) query.set("search", searchValue);
  const page = await fetchJson(`/article-variants/page?${query.toString()}`);
  renderTurkishNewsTable(page.items || [], page);

  const items = Array.isArray(page.items) ? page.items : [];
  if (!items.length) {
    if (root) root.innerHTML = "<p class=\"muted\">No Turkish variants yet. Use Approve & Convert to TR from a pipeline run or newsletter editor.</p>";
    state.selectedTrVariantId = null;
    return;
  }

  const preferred = state.selectedTrVariantId && items.some((row) => String(row.id) === String(state.selectedTrVariantId))
    ? String(state.selectedTrVariantId)
    : String(items[0].id);
  state.selectedTrVariantId = preferred;
  await showTurkishVariantDetail(preferred);

  if (options.autoSelect) {
    renderTurkishNewsTable(items, page);
  }
}

function renderTurkishNewsTable(items, page) {
  const root = document.getElementById("trNewsTable");
  if (!root) return;
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) {
    root.innerHTML = "<p>No Turkish variants</p>";
    return;
  }

  const tableKey = "newsTr";

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "Turkish variants" })}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th>uuid</th>
            <th>article</th>
            <th data-sort="articlePublishedAt" class="th-sort">published${sortArrow(tableKey, "articlePublishedAt")}</th>
            <th>provider</th>
            <th>title</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => {
            const selected = String(row.id) === String(state.selectedTrVariantId);
            const article = row.article || {};
            const publishedAt = article.publishedAt ? formatDateTime(article.publishedAt) : "";
            const provider = String(row.provider || "");
            const title = String(row.title || "Untitled");
            const url = String(article.url || "");
            return `
              <tr class="${selected ? "selected" : ""}">
                <td><button class="nl-link-btn" data-open-tr-variant="${escapeHtml(String(row.id))}">${escapeHtml(String(row.id).slice(0, 12))}...</button></td>
                <td class="mono">${escapeHtml(String(row.articleId || article.id || ""))}</td>
                <td>${escapeHtml(publishedAt)}</td>
                <td>${escapeHtml(provider)}</td>
                <td>
                  <div class="title-wrap">
                    <a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(truncateText(title, 96))}</a>
                    <div class="muted small">${escapeHtml(truncateText(row.summary || "", 140))}</div>
                  </div>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(tableKey, column, "desc");
      await refreshTurkishNews({ autoSelect: true });
    });
  });

  root.querySelectorAll("button[data-open-tr-variant]").forEach((button) => {
    button.addEventListener("click", async () => {
      const variantId = button.getAttribute("data-open-tr-variant");
      if (!variantId) return;
      state.selectedTrVariantId = variantId;
      await showTurkishVariantDetail(variantId);
      renderTurkishNewsTable(rows, page);
    });
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset - tableState.limit);
      await refreshTurkishNews({ autoSelect: true });
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset + tableState.limit);
      await refreshTurkishNews({ autoSelect: true });
    });
  });
}

async function showTurkishVariantDetail(variantId) {
  const root = document.getElementById("trNewsDetail");
  if (!root) return;
  root.innerHTML = "<p class=\"muted\">Loading Turkish variant...</p>";

  try {
    const payload = await fetchJson(`/article-variants/${encodeURIComponent(variantId)}`);
    const variant = payload.variant || {};
    const article = payload.article || {};
    const source = payload.source || {};

    root.innerHTML = `
      <div class="panel-header">
        <h3>${escapeHtml(variant.title || "Turkish variant")}</h3>
        <div class="panel-actions">
          <button class="pill-link" data-open-original="${escapeHtml(String(article.id || ""))}">Open Original</button>
          <button class="pill-link" data-open-local-llm="${escapeHtml(String(article.id || ""))}">Chat</button>
          <a class="pill-link" href="${escapeHtml(article.url || "#")}" target="_blank" rel="noreferrer">Source</a>
        </div>
      </div>

      <div class="nl-kv">
        <span>variantId</span><code>${escapeHtml(String(variant.id || ""))}</code>
        <span>articleId</span><span class="mono">${escapeHtml(String(variant.articleId || article.id || ""))}</span>
        <span>provider</span><span>${escapeHtml(String(variant.provider || ""))}</span>
        <span>tone</span><span>${escapeHtml(String(variant.tone || ""))}</span>
        <span>context</span><span>${escapeHtml(String(variant.contextLevel || ""))}</span>
        <span>updated</span><span>${escapeHtml(formatDateTime(variant.updatedAt))}</span>
      </div>

      <div class="panel-section">
        <h4>Summary (TR)</h4>
        <p>${escapeHtml(variant.summary || "")}</p>
      </div>

      <details class="panel-section">
        <summary>Original Article (English)</summary>
        <div class="nl-kv">
          <span>title</span><span>${escapeHtml(article.title || "")}</span>
          <span>topic</span><span>${escapeHtml(String(article.topic || ""))}</span>
          <span>source</span><span>${escapeHtml(String(source.name || source.id || ""))}</span>
        </div>
        <p>${escapeHtml(article.summary || "")}</p>
      </details>

      <details class="panel-section">
        <summary>Request Payload</summary>
        ${renderJsonPre(variant.requestJson || null)}
      </details>

      <details class="panel-section">
        <summary>Model Response</summary>
        ${renderJsonPre(variant.responseJson || null)}
      </details>
    `;

    root.querySelectorAll("button[data-open-original]").forEach((button) => {
      button.addEventListener("click", async () => {
        const articleId = Number(button.getAttribute("data-open-original"));
        if (!Number.isFinite(articleId)) return;
        state.selectedArticleId = articleId;
        activateTab("news");
        await refreshNews();
      });
    });

    root.querySelectorAll("button[data-open-local-llm]").forEach((button) => {
      button.addEventListener("click", async () => {
        const articleId = Number(button.getAttribute("data-open-local-llm"));
        if (!Number.isFinite(articleId)) return;
        await openLocalLlmForArticle(articleId);
      });
    });
  } catch (error) {
    root.innerHTML = `<p class="muted">${escapeHtml(String(error))}</p>`;
  }
}

async function openLocalLlmForArticle(articleId) {
  state.selectedLocalLlmArticleId = Number(articleId);
  activateTab("local-llm");
  const input = document.getElementById("localLlmArticleIdInput");
  if (input) input.value = String(articleId);
  await loadLocalLlmArticle(articleId);
  await refreshLocalLlm();
}

async function refreshLocalLlm() {
  const raw = document.getElementById("localLlmArticleIdInput")?.value?.trim?.() || "";
  const parsed = raw ? Number(raw) : null;
  state.selectedLocalLlmArticleId = raw && Number.isFinite(parsed) ? parsed : null;
  await Promise.all([
    refreshLocalLlmRuns(),
    refreshLocalLlmSessions(),
  ]);
}

function llmEditorTokenEstimateFromWords(wordCount) {
  if (!Number.isFinite(Number(wordCount)) || Number(wordCount) <= 0) return 0;
  return Math.ceil(Number(wordCount) / LLM_EDITOR_WORDS_PER_TOKEN);
}

function llmEditorWordCount(text) {
  const words = String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.length;
}

function llmEditorTokenEstimate(text) {
  return llmEditorTokenEstimateFromWords(llmEditorWordCount(text));
}

function getLlmEditorSettings() {
  const maxInputTokens = clampNumber(document.getElementById("llmEditorMaxInputTokens")?.value ?? "", 500, 8192);
  const overlapTokens = clampNumber(document.getElementById("llmEditorOverlapTokens")?.value ?? "", 0, 4000);
  const outputTokens = clampNumber(document.getElementById("llmEditorOutputTokens")?.value ?? "", 128, 4096);
  const temperature = clampNumber(document.getElementById("llmEditorTemperature")?.value ?? "", 0, 2);
  return {
    maxInputTokens: Math.floor(maxInputTokens),
    overlapTokens: Math.floor(overlapTokens),
    outputTokens: Math.floor(outputTokens),
    temperature,
  };
}

function buildLlmEditorChunks(sourceText, settings) {
  const words = String(sourceText || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return [];

  const maxWords = Math.max(120, Math.floor(settings.maxInputTokens * LLM_EDITOR_WORDS_PER_TOKEN));
  const overlapWords = Math.max(
    0,
    Math.min(maxWords - 40, Math.floor(settings.overlapTokens * LLM_EDITOR_WORDS_PER_TOKEN)),
  );
  const stepWords = Math.max(40, maxWords - overlapWords);

  const chunks = [];
  for (let start = 0; start < words.length; start += stepWords) {
    const end = Math.min(words.length, start + maxWords);
    const chunkWords = words.slice(start, end);
    const text = chunkWords.join(" ");
    chunks.push({
      index: chunks.length,
      startWord: start + 1,
      endWord: end,
      wordCount: chunkWords.length,
      tokenEstimate: llmEditorTokenEstimateFromWords(chunkWords.length),
      text,
    });
    if (end >= words.length) break;
  }
  return chunks;
}

function renderLlmEditorStats(sourceText, chunks, settings) {
  const root = document.getElementById("llmEditorStats");
  if (!root) return;

  const chars = String(sourceText || "").length;
  const words = llmEditorWordCount(sourceText);
  const tokens = llmEditorTokenEstimateFromWords(words);
  const pages = chars ? Math.ceil(chars / LLM_EDITOR_CHARS_PER_PAGE) : 0;
  const selectedChunk = chunks[state.llmEditor.selectedChunkIndex] || null;

  root.innerHTML = `
    <div class="card"><strong>Chars</strong><div>${chars.toLocaleString()}</div></div>
    <div class="card"><strong>Words</strong><div>${words.toLocaleString()}</div></div>
    <div class="card"><strong>Est. Tokens</strong><div>${tokens.toLocaleString()}</div></div>
    <div class="card"><strong>Est. Pages</strong><div>${pages.toLocaleString()}</div></div>
    <div class="card"><strong>Chunks</strong><div>${chunks.length.toLocaleString()}</div></div>
    <div class="card"><strong>Selected</strong><div>${selectedChunk ? `${selectedChunk.index + 1}/${chunks.length}` : "0/0"}</div></div>
    <div class="card"><strong>Input Budget</strong><div>${settings.maxInputTokens.toLocaleString()}</div></div>
    <div class="card"><strong>Output Budget</strong><div>${settings.outputTokens.toLocaleString()}</div></div>
  `;
}

function renderLlmEditorChunkPreview() {
  const previewEl = document.getElementById("llmEditorChunkPreview");
  if (!previewEl) return;
  const chunk = state.llmEditor.chunks[state.llmEditor.selectedChunkIndex] || null;
  if (!chunk) {
    previewEl.value = "";
    return;
  }
  const header = `Chunk ${chunk.index + 1}/${state.llmEditor.chunks.length} | words:${chunk.wordCount} | estTokens:${chunk.tokenEstimate} | wordRange:${chunk.startWord}-${chunk.endWord}`;
  previewEl.value = `${header}\n\n${chunk.text}`;
}

async function refreshLlmEditor() {
  const sourceInput = document.getElementById("llmEditorSourceInput");
  const chunkSelect = document.getElementById("llmEditorChunkIndex");
  if (!sourceInput || !chunkSelect) return;

  const sourceText = String(sourceInput.value || "");
  const settings = getLlmEditorSettings();
  const chunks = buildLlmEditorChunks(sourceText, settings);
  state.llmEditor.chunks = chunks;

  const currentIndex = clampNumber(state.llmEditor.selectedChunkIndex, 0, Math.max(0, chunks.length - 1));
  state.llmEditor.selectedChunkIndex = chunks.length ? currentIndex : 0;

  chunkSelect.innerHTML = chunks.length
    ? chunks.map((chunk) => (
      `<option value="${chunk.index}">Chunk ${chunk.index + 1}/${chunks.length} · ${chunk.tokenEstimate} tok · w${chunk.startWord}-${chunk.endWord}</option>`
    )).join("")
    : `<option value="0">No chunks</option>`;
  chunkSelect.disabled = chunks.length <= 1;
  chunkSelect.value = String(state.llmEditor.selectedChunkIndex);

  renderLlmEditorStats(sourceText, chunks, settings);
  renderLlmEditorChunkPreview();
}

function composeLlmEditorUserPrompt(chunk, totalChunks) {
  const chunkLabel = `Chunk ${chunk.index + 1}/${totalChunks}`;
  return [
    "Task: Rewrite the source text into a Turkish daily EV briefing.",
    "Output format:",
    "- Short headline",
    "- 5-8 bullets with concrete facts",
    "- 'Neden onemli?' section (2-3 sentences)",
    "- 'Kaynak ozeti' section (1-2 sentences)",
    "",
    "Rules:",
    "- Use only facts in source text.",
    "- No hallucination, no fabricated numbers.",
    "- Keep wording concise and newsroom-ready.",
    "",
    `${chunkLabel} follows between SOURCE_TEXT_START and SOURCE_TEXT_END.`,
    "SOURCE_TEXT_START",
    chunk.text,
    "SOURCE_TEXT_END",
  ].join("\n");
}

async function applyLlmEditorToLocalLlm({ openLocalTab = false } = {}) {
  const statusEl = document.getElementById("llmEditorApplyStatus");
  await refreshLlmEditor();

  const settings = getLlmEditorSettings();
  const chunk = state.llmEditor.chunks[state.llmEditor.selectedChunkIndex] || null;
  if (!chunk) {
    if (statusEl) statusEl.textContent = "Paste source text first.";
    return;
  }

  const providerSelect = document.getElementById("localLlmProviderSelect");
  const modelSelect = document.getElementById("localLlmModelSelect");
  const includeContext = document.getElementById("localLlmIncludeContext");
  const temperatureInput = document.getElementById("localLlmTemperatureInput");
  const maxTokensInput = document.getElementById("localLlmMaxTokensInput");
  const systemPromptInput = document.getElementById("localLlmSystemPromptInput");
  const userPromptInput = document.getElementById("localLlmUserPromptInput");
  const labelInput = document.getElementById("localLlmRunLabelInput");
  const localStatusEl = document.getElementById("localLlmPromptStatus");

  if (providerSelect) {
    providerSelect.value = "local";
    providerSelect.dispatchEvent(new Event("change"));
  }
  if (modelSelect) {
    const localDefaultOption = Array.from(modelSelect.options || []).find((option) =>
      String(option.value || "") === LOCAL_LLM_PROVIDER_DEFAULT_MODEL.local
      && String(option.dataset.provider || "") === "local",
    );
    modelSelect.value = localDefaultOption ? String(localDefaultOption.value) : LOCAL_LLM_PROVIDER_DEFAULT_MODEL.local;
    modelSelect.dispatchEvent(new Event("change"));
  }
  if (includeContext) includeContext.checked = false;
  if (temperatureInput) temperatureInput.value = String(settings.temperature);
  if (maxTokensInput) maxTokensInput.value = String(settings.outputTokens);
  if (labelInput) labelInput.value = `llm-editor-chunk-${chunk.index + 1}-of-${state.llmEditor.chunks.length}`;
  if (systemPromptInput) {
    systemPromptInput.value = [
      "You are an EV/SDV/Battery Turkish newsroom editor.",
      "Summarize only the provided source text.",
      "Be accurate, concise, and factual.",
    ].join(" ");
  }
  if (userPromptInput) {
    userPromptInput.value = composeLlmEditorUserPrompt(chunk, state.llmEditor.chunks.length);
  }
  if (localStatusEl) {
    localStatusEl.textContent = `Prepared from LLM Editor: chunk ${chunk.index + 1}/${state.llmEditor.chunks.length}`;
  }
  if (statusEl) {
    statusEl.textContent = `Applied chunk ${chunk.index + 1}/${state.llmEditor.chunks.length} (${chunk.tokenEstimate} est. input tokens).`;
  }

  if (openLocalTab) {
    activateTab("local-llm");
    await refreshLocalLlm();
  }
}

function setLlmEditorPreset3Pages() {
  const maxInputEl = document.getElementById("llmEditorMaxInputTokens");
  const overlapEl = document.getElementById("llmEditorOverlapTokens");
  const outputEl = document.getElementById("llmEditorOutputTokens");
  const tempEl = document.getElementById("llmEditorTemperature");
  if (maxInputEl) maxInputEl.value = String(LLM_EDITOR_PRESET_3_PAGES.maxInputTokens);
  if (overlapEl) overlapEl.value = String(LLM_EDITOR_PRESET_3_PAGES.overlapTokens);
  if (outputEl) outputEl.value = String(LLM_EDITOR_PRESET_3_PAGES.outputTokens);
  if (tempEl) tempEl.value = String(LLM_EDITOR_PRESET_3_PAGES.temperature);
}

async function loadLocalLlmArticle(articleId) {
  const root = document.getElementById("localLlmArticleContext");
  if (!root) return;
  if (!Number.isFinite(Number(articleId))) {
    root.innerHTML = "<p class=\"muted\">Load an article to attach it as context.</p>";
    return;
  }

  root.innerHTML = "<p class=\"muted\">Loading article context...</p>";
  try {
    const payload = await fetchJson(`/articles/${encodeURIComponent(articleId)}`);
    const article = payload.article || {};
    const source = payload.source || {};
    const variants = Array.isArray(payload.variants) ? payload.variants : [];
    const trVariant = variants.find((v) => String(v.language || "").toLowerCase() === "tr") || null;

    root.innerHTML = `
      <div class="panel-header">
        <h3>Article Context</h3>
        <div class="panel-actions">
          <button class="pill-link" data-open-article="${escapeHtml(String(article.id || ""))}">Open in News</button>
          <a class="pill-link" href="${escapeHtml(article.url || "#")}" target="_blank" rel="noreferrer">Source</a>
        </div>
      </div>

      <div class="nl-kv">
        <span>articleId</span><code>${escapeHtml(String(article.id || ""))}</code>
        <span>topic</span><span>${escapeHtml(String(article.topic || ""))}</span>
        <span>language</span><span>${escapeHtml(String(article.language || ""))}</span>
        <span>source</span><span>${escapeHtml(String(source.name || source.id || ""))}</span>
        <span>published</span><span>${escapeHtml(formatDateTime(article.publishedAt))}</span>
        <span>tr variant</span><span>${trVariant ? `yes (${escapeHtml(String(trVariant.provider || ""))})` : "no"}</span>
      </div>

      <div class="panel-section">
        <h4>${escapeHtml(article.title || "Untitled")}</h4>
        <p>${escapeHtml(article.summary || "")}</p>
      </div>

      <details class="panel-section">
        <summary>Full Text</summary>
        <pre>${escapeHtml(article.fullText || "")}</pre>
      </details>

      <details class="panel-section">
        <summary>Extracted Facts</summary>
        ${renderJsonPre(article.extractedFactsJson || null)}
      </details>
    `;

    root.querySelectorAll("button[data-open-article]").forEach((button) => {
      button.addEventListener("click", async () => {
        const nextId = Number(button.getAttribute("data-open-article"));
        if (!Number.isFinite(nextId)) return;
        state.selectedArticleId = nextId;
        activateTab("news");
        await refreshNews();
      });
    });

    // Prefill prompt defaults for localization if empty.
    const systemEl = document.getElementById("localLlmSystemPromptInput");
    const userEl = document.getElementById("localLlmUserPromptInput");
    if (systemEl && !String(systemEl.value || "").trim()) {
      systemEl.value = "You are a precise editor for EV/SDV/Battery news. Use only facts provided in the article context. If uncertain, say it is reported. Keep links and do not hallucinate.";
    }
    if (userEl && !String(userEl.value || "").trim()) {
      userEl.value = [
        "Rewrite this article for a Turkish daily EV briefing in a playful but professional tone.",
        "",
        "Output format:",
        "- A short Turkish headline",
        "- 4-7 bullet insights (each bullet must be grounded in the article context)",
        "- 'Neden önemli?' (why it matters) in 2-3 sentences",
        "- End with: Kaynak: <original URL>",
        "",
        "Constraints: No copying long phrases verbatim from the article. No invented numbers. Keep it concise.",
      ].join("\\n");
    }
  } catch (error) {
    root.innerHTML = `<p class="muted">${escapeHtml(String(error))}</p>`;
  }
}

async function sendLocalLlmPrompt() {
  const sendBtn = document.getElementById("localLlmSendPromptBtn");
  const statusEl = document.getElementById("localLlmPromptStatus");
  const responseEl = document.getElementById("localLlmPromptResponse");
  const articleIdRaw = document.getElementById("localLlmArticleIdInput")?.value?.trim?.() || "";
  const articleId = articleIdRaw ? Number(articleIdRaw) : null;

  const provider = String(document.getElementById("localLlmProviderSelect")?.value || "local").trim().toLowerCase();
  const model = String(document.getElementById("localLlmModelSelect")?.value || "").trim();
  const includeContext = Boolean(document.getElementById("localLlmIncludeContext")?.checked);
  const label = document.getElementById("localLlmRunLabelInput")?.value?.trim?.() || "";
  const systemPrompt = document.getElementById("localLlmSystemPromptInput")?.value ?? "";
  const userPrompt = document.getElementById("localLlmUserPromptInput")?.value ?? "";
  const temperature = Number(document.getElementById("localLlmTemperatureInput")?.value ?? "");
  const maxTokens = Number(document.getElementById("localLlmMaxTokensInput")?.value ?? "");

  if (statusEl) statusEl.textContent = "Sending prompt…";
  if (sendBtn) sendBtn.disabled = true;
  if (responseEl) responseEl.value = "";

  try {
    const payload = await fetchJson("/local-llm/prompt", {
      method: "POST",
      body: JSON.stringify({
        articleId: Number.isFinite(articleId) ? articleId : null,
        includeArticleContext: includeContext,
        label: label || null,
        provider,
        model: model || undefined,
        systemPrompt,
        userPrompt,
        temperature: Number.isFinite(temperature) ? temperature : undefined,
        maxTokens: Number.isFinite(maxTokens) ? Math.floor(maxTokens) : undefined,
        store: false,
      }),
    });

    const content = payload.output?.content || "";
    const reasoning = payload.output?.reasoning || "";
    if (responseEl) {
      responseEl.value = reasoning && reasoning !== content ? `${content}\n\n[reasoning]\n${reasoning}` : content;
    }
    if (statusEl) {
      const runId = payload.run?.id ? String(payload.run.id) : "";
      statusEl.textContent = `OK in ${payload.durationMs ?? "?"}ms${runId ? ` (run ${runId.slice(0, 10)}...)` : ""}`;
    }

    await refreshLocalLlmRuns();
    if (payload.run?.id) {
      state.selectedLocalLlmRunId = payload.run.id;
      await showLocalLlmRunDetail(payload.run.id);
    }
  } catch (error) {
    if (statusEl) statusEl.textContent = `Error: ${String(error)}`;
  } finally {
    if (sendBtn) sendBtn.disabled = false;
  }
}

async function createLocalLlmSession() {
  const statusEl = document.getElementById("localLlmPromptStatus");
  const btn = document.getElementById("localLlmCreateSessionBtn");
  const articleIdRaw = document.getElementById("localLlmArticleIdInput")?.value?.trim?.() || "";
  const articleId = articleIdRaw ? Number(articleIdRaw) : null;
  const includeContext = Boolean(document.getElementById("localLlmIncludeContext")?.checked);
  const provider = String(document.getElementById("localLlmProviderSelect")?.value || "local").trim().toLowerCase();
  const model = String(document.getElementById("localLlmModelSelect")?.value || "").trim();
  const systemPrompt = document.getElementById("localLlmSystemPromptInput")?.value ?? "";

  if (btn) btn.disabled = true;
  try {
    const payload = await fetchJson("/local-llm/sessions", {
      method: "POST",
      body: JSON.stringify({
        articleId: Number.isFinite(articleId) ? articleId : null,
        includeArticleContext: includeContext,
        systemPrompt,
        provider,
        model: model || undefined,
      }),
    });
    const session = payload.session || null;
    if (session?.id) {
      state.selectedLocalLlmSessionId = session.id;
      if (statusEl) statusEl.textContent = `Chat session created: ${String(session.id).slice(0, 10)}…`;
      await refreshLocalLlmSessions();
      await showLocalLlmSession(session.id);
    }
  } catch (error) {
    if (statusEl) statusEl.textContent = `Error: ${String(error)}`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function refreshLocalLlmRuns() {
  const root = document.getElementById("localLlmRunsTable");
  if (!root) return;
  const tableKey = "localRuns";
  const table = getTableState(tableKey);
  const articleId = state.selectedLocalLlmArticleId;
  const articleParam = Number.isFinite(Number(articleId)) ? `&articleId=${encodeURIComponent(String(articleId))}` : "";
  const query = new URLSearchParams({
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "createdAt"),
    sortDir: String(table.sortDir || "desc"),
  });
  const page = await fetchJson(`/local-llm/runs/page?${query.toString()}${articleParam}`);
  const rows = Array.isArray(page.items) ? page.items : [];

  if (!rows.length) {
    root.innerHTML = "<p class=\"muted\">No Local LLM runs yet.</p>";
    const detail = document.getElementById("localLlmRunDetail");
    if (detail) detail.innerHTML = "<p class=\"muted\">Select a run UUID to inspect payload and response.</p>";
    state.selectedLocalLlmRunId = null;
    return;
  }

  const preferred = state.selectedLocalLlmRunId && rows.some((row) => String(row.id) === String(state.selectedLocalLlmRunId))
    ? String(state.selectedLocalLlmRunId)
    : String(rows[0].id);
  state.selectedLocalLlmRunId = preferred;

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "Local LLM runs" })}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th>uuid</th>
            <th>article</th>
            <th>status</th>
            <th data-sort="createdAt" class="th-sort">created${sortArrow(tableKey, "createdAt")}</th>
            <th>model</th>
            <th>preview</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => {
            const selected = String(row.id) === String(state.selectedLocalLlmRunId);
            const article = row.article || {};
            const preview = String(row.responsePreview || "");
	            return `
	              <tr class="${selected ? "selected" : ""}">
	                <td><button class="nl-link-btn" data-open-llm-run="${escapeHtml(String(row.id))}">${escapeHtml(String(row.id).slice(0, 12))}...</button></td>
	                <td class="mono">${escapeHtml(String(row.articleId || article.id || ""))}</td>
	                <td><span class="status-chip status-${escapeHtml(String(row.status || ""))}">${escapeHtml(String(row.status || ""))}</span></td>
	                <td>${escapeHtml(formatDateTime(row.createdAt))}</td>
	                <td>${escapeHtml(truncateText(String(row.model || ""), 24))}</td>
	                <td class="muted small">${escapeHtml(truncateText(preview, 140))}</td>
	              </tr>
	            `;
	          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(tableKey, column, "desc");
      await refreshLocalLlmRuns();
    });
  });

  root.querySelectorAll("button[data-open-llm-run]").forEach((button) => {
    button.addEventListener("click", async () => {
      const runId = button.getAttribute("data-open-llm-run");
      if (!runId) return;
      state.selectedLocalLlmRunId = runId;
      await showLocalLlmRunDetail(runId);
      await refreshLocalLlmRuns();
    });
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset - tableState.limit);
      await refreshLocalLlmRuns();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset + tableState.limit);
      await refreshLocalLlmRuns();
    });
  });

  await showLocalLlmRunDetail(preferred);
}

async function showLocalLlmRunDetail(runId) {
  const root = document.getElementById("localLlmRunDetail");
  if (!root) return;
  root.innerHTML = "<p class=\"muted\">Loading run...</p>";

  try {
    const payload = await fetchJson(`/local-llm/runs/${encodeURIComponent(runId)}`);
    const run = payload.run || {};
    const article = payload.article || null;
    const status = String(run.status || "");
    const articleId = article?.id ?? run.articleId ?? null;

    root.innerHTML = `
      <div class="panel-header">
        <h3>Run ${escapeHtml(String(run.id || "").slice(0, 12))}...</h3>
        <div class="panel-actions">
          ${Number.isFinite(Number(articleId)) ? `<button class="pill-link" data-open-article="${escapeHtml(String(articleId))}">Open Article</button>` : ""}
          ${Number.isFinite(Number(articleId)) ? `<button class="pill-link" data-create-session="${escapeHtml(String(articleId))}">Chat</button>` : `<button class="pill-link" data-create-session="">Chat</button>`}
        </div>
      </div>

	      <div class="nl-kv">
	        <span>status</span><span>${escapeHtml(status)}</span>
	        <span>model</span><span>${escapeHtml(String(run.model || ""))}</span>
	        <span>endpoint</span><span class="mono">${escapeHtml(truncateText(String(run.endpointUrl || ""), 48))}</span>
	        <span>duration</span><span>${escapeHtml(String(run.durationMs ?? ""))}ms</span>
	        <span>created</span><span>${escapeHtml(formatDateTime(run.createdAt))}</span>
	        <span>label</span><span>${escapeHtml(String(run.label || ""))}</span>
	      </div>

      ${run.errorMessage ? `<div class="panel-section"><h4>Error</h4><p>${escapeHtml(String(run.errorMessage))}</p></div>` : ""}

	      ${run.responseText ? `<div class="panel-section"><h4>Response</h4><pre>${escapeHtml(String(run.responseText || ""))}</pre></div>` : ""}

      <details class="panel-section">
        <summary>Request Payload</summary>
        ${renderJsonPre(run.requestJson || null)}
      </details>

      <details class="panel-section">
        <summary>Model Response</summary>
        ${renderJsonPre(run.responseJson || null)}
      </details>
    `;

    root.querySelectorAll("button[data-open-article]").forEach((button) => {
      button.addEventListener("click", async () => {
        const nextId = Number(button.getAttribute("data-open-article"));
        if (!Number.isFinite(nextId)) return;
        state.selectedArticleId = nextId;
        activateTab("news");
        await refreshNews();
      });
    });

    root.querySelectorAll("button[data-create-session]").forEach((button) => {
      button.addEventListener("click", async () => {
        if (Number.isFinite(Number(articleId))) {
          const input = document.getElementById("localLlmArticleIdInput");
          if (input) input.value = String(articleId);
          state.selectedLocalLlmArticleId = Number(articleId);
        }
        await createLocalLlmSession();
      });
    });
  } catch (error) {
    root.innerHTML = `<p class="muted">${escapeHtml(String(error))}</p>`;
  }
}

async function refreshLocalLlmSessions() {
  const root = document.getElementById("localLlmSessionsTable");
  if (!root) return;
  const tableKey = "localSessions";
  const table = getTableState(tableKey);
  const articleId = state.selectedLocalLlmArticleId;
  const articleParam = Number.isFinite(Number(articleId)) ? `&articleId=${encodeURIComponent(String(articleId))}` : "";
  const query = new URLSearchParams({
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "updatedAt"),
    sortDir: String(table.sortDir || "desc"),
  });
  const page = await fetchJson(`/local-llm/sessions/page?${query.toString()}${articleParam}`);
  const rows = Array.isArray(page.items) ? page.items : [];

  if (!rows.length) {
    root.innerHTML = "<p class=\"muted\">No chat sessions yet.</p>";
    const panel = document.getElementById("localLlmChatPanel");
    if (panel) panel.innerHTML = "<p class=\"muted\">Select a session to open the chat.</p>";
    state.selectedLocalLlmSessionId = null;
    return;
  }

  const preferred = state.selectedLocalLlmSessionId && rows.some((row) => String(row.id) === String(state.selectedLocalLlmSessionId))
    ? String(state.selectedLocalLlmSessionId)
    : String(rows[0].id);
  state.selectedLocalLlmSessionId = preferred;

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "Chat sessions" })}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th>uuid</th>
            <th>article</th>
            <th>title</th>
            <th>messages</th>
            <th data-sort="updatedAt" class="th-sort">updated${sortArrow(tableKey, "updatedAt")}</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map((row) => {
            const selected = String(row.id) === String(state.selectedLocalLlmSessionId);
            const article = row.article || {};
	            return `
	              <tr class="${selected ? "selected" : ""}">
	                <td><button class="nl-link-btn" data-open-llm-session="${escapeHtml(String(row.id))}">${escapeHtml(String(row.id).slice(0, 12))}...</button></td>
	                <td class="mono">${escapeHtml(String(row.articleId || article.id || ""))}</td>
	                <td>${escapeHtml(truncateText(String(row.title || ""), 46))}</td>
	                <td>${escapeHtml(String(row.messageCount ?? 0))}</td>
	                <td>${escapeHtml(formatDateTime(row.updatedAt))}</td>
	              </tr>
	            `;
	          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(tableKey, column, "desc");
      await refreshLocalLlmSessions();
    });
  });

  root.querySelectorAll("button[data-open-llm-session]").forEach((button) => {
    button.addEventListener("click", async () => {
      const sessionId = button.getAttribute("data-open-llm-session");
      if (!sessionId) return;
      state.selectedLocalLlmSessionId = sessionId;
      await showLocalLlmSession(sessionId);
      await refreshLocalLlmSessions();
    });
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset - tableState.limit);
      await refreshLocalLlmSessions();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset + tableState.limit);
      await refreshLocalLlmSessions();
    });
  });

  await showLocalLlmSession(preferred);
}

async function showLocalLlmSession(sessionId) {
  const root = document.getElementById("localLlmChatPanel");
  if (!root) return;
  root.innerHTML = "<p class=\"muted\">Loading chat…</p>";

  try {
    const payload = await fetchJson(`/local-llm/sessions/${encodeURIComponent(sessionId)}`);
    const session = payload.session || {};
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    const article = payload.article || null;

    root.innerHTML = `
      <div class="panel-header">
        <h3>${escapeHtml(session.title || "Chat Session")}</h3>
        <div class="panel-actions">
          ${article?.id ? `<button class="pill-link" data-open-article="${escapeHtml(String(article.id))}">Open Article</button>` : ""}
        </div>
      </div>

	      <div class="nl-kv">
	        <span>sessionId</span><code>${escapeHtml(String(session.id || ""))}</code>
	        <span>model</span><span>${escapeHtml(String(session.model || ""))}</span>
	        <span>updated</span><span>${escapeHtml(formatDateTime(session.updatedAt))}</span>
	      </div>

      <div class="chat-thread" role="log" aria-live="polite">
        ${messages.length
          ? messages.map((msg) => {
            const role = String(msg.role || "");
            const bubbleClass = role === "user" ? "user" : "assistant";
	            return `
	              <div class="chat-bubble ${bubbleClass}">
	                <strong>${escapeHtml(role)}</strong>
	                <div>${escapeHtml(String(msg.content || ""))}</div>
	                <div class="chat-meta">${escapeHtml(formatDateTime(msg.createdAt))}${msg.durationMs ? ` · ${escapeHtml(String(msg.durationMs))}ms` : ""}</div>
	              </div>
	            `;
	          }).join("")
          : `<p class="muted">No messages yet. Send one below.</p>`
        }
      </div>

      <div class="chat-compose">
        <textarea id="localLlmChatInput" placeholder="Type a message..."></textarea>
        <button id="localLlmChatSendBtn" type="button">Send</button>
      </div>
    `;

    root.querySelectorAll("button[data-open-article]").forEach((button) => {
      button.addEventListener("click", async () => {
        const articleId = Number(button.getAttribute("data-open-article"));
        if (!Number.isFinite(articleId)) return;
        state.selectedArticleId = articleId;
        activateTab("news");
        await refreshNews();
      });
    });

    const sendBtn = document.getElementById("localLlmChatSendBtn");
    const inputEl = document.getElementById("localLlmChatInput");
    sendBtn?.addEventListener("click", async () => {
      const content = String(inputEl?.value || "").trim();
      if (!content) return;
      sendBtn.disabled = true;
      try {
        await fetchJson(`/local-llm/sessions/${encodeURIComponent(sessionId)}/messages`, {
          method: "POST",
          body: JSON.stringify({ content }),
        });
        if (inputEl) inputEl.value = "";
        await showLocalLlmSession(sessionId);
        await refreshLocalLlmSessions();
      } catch (error) {
        // eslint-disable-next-line no-alert
        window.alert(String(error));
      } finally {
        sendBtn.disabled = false;
      }
    });
  } catch (error) {
    root.innerHTML = `<p class="muted">${escapeHtml(String(error))}</p>`;
  }
}

async function refreshNewsletterTr() {
  const status = document.getElementById("newsletterTrStatus")?.value ?? "";
  const root = document.getElementById("newsletterTrDocs");
  const previewRoot = document.getElementById("newsletterTrPreview");
  if (!root || !previewRoot) return;

  const tableKey = "newsletterDocsTr";
  const table = getTableState(tableKey);
  const query = new URLSearchParams({
    language: "tr",
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "updated_at"),
    sortDir: String(table.sortDir || "desc"),
  });
  if (status) query.set("status", status);
  const page = await fetchJson(`/newsletter/documents/page?${query.toString()}`);
  const docs = Array.isArray(page.items) ? page.items : [];

  if (!docs.length) {
    root.innerHTML = "<p>No Turkish newsletters yet.</p>";
    previewRoot.innerHTML = "<p class=\"muted\">Run pipeline then Approve & Convert to TR.</p>";
    state.selectedTrNewsletterDocId = null;
    state.selectedTrNewsletterDoc = null;
    return;
  }

  if (!docs.some((doc) => doc.id === state.selectedTrNewsletterDocId)) {
    state.selectedTrNewsletterDocId = docs[0].id;
  }

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "Turkish newsletter documents" })}
    <div class="table newsletter-docs-table">
      <table>
        <tr>
          <th></th>
          <th>id</th>
          <th>doc status</th>
          <th>tr status</th>
          <th data-sort="post_date" class="th-sort">post date${sortArrow(tableKey, "post_date")}</th>
          <th data-sort="updated_at" class="th-sort">updated${sortArrow(tableKey, "updated_at")}</th>
        </tr>
        ${docs.map((doc) => {
          const selected = doc.id === state.selectedTrNewsletterDocId;
          const collections = doc.newsletter?.news_collections || [];
          const collection = collections[0] || null;
          const variants = collection?.language_variants || [];
          const trVariant = variants.find((v) => String(v.language || "").toLowerCase() === "tr") || null;
          const trStatus = trVariant?.post_status || "draft";
          return `<tr class="${selected ? "selected" : ""}">
            <td><button data-select-tr-doc="${escapeHtml(doc.id)}">${selected ? "Selected" : "Open"}</button></td>
            <td title="${escapeHtml(doc.id)}"><code>${escapeHtml(doc.id.slice(0, 12))}...</code></td>
            <td><span class="status-chip status-${escapeHtml(doc.status)}">${escapeHtml(doc.status)}</span></td>
            <td><span class="status-chip status-${escapeHtml(trStatus)}">${escapeHtml(trStatus)}</span></td>
            <td>${escapeHtml(doc.post_date)}</td>
            <td>${escapeHtml(formatDateTime(doc.updated_at))}</td>
          </tr>`;
        }).join("")}
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(tableKey, column, "desc");
      await refreshNewsletterTr();
    });
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset - tableState.limit);
      await refreshNewsletterTr();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset + tableState.limit);
      await refreshNewsletterTr();
    });
  });

  root.querySelectorAll("button[data-select-tr-doc]").forEach((button) => {
    button.addEventListener("click", async () => {
      const docId = button.getAttribute("data-select-tr-doc");
      if (!docId) return;
      state.selectedTrNewsletterDocId = docId;
      const doc = await fetchJson(`/newsletter/documents/${encodeURIComponent(docId)}`);
      state.selectedTrNewsletterDoc = doc;
      await renderTurkishNewsletterPreview(doc);
      await refreshNewsletterTr();
    });
  });

  const selectedDocId = state.selectedTrNewsletterDocId || docs[0].id;
  const doc = await fetchJson(`/newsletter/documents/${encodeURIComponent(selectedDocId)}`);
  state.selectedTrNewsletterDoc = doc;
  state.selectedTrNewsletterDocId = selectedDocId;
  await renderTurkishNewsletterPreview(doc);
}

async function renderTurkishNewsletterPreview(doc) {
  const previewRoot = document.getElementById("newsletterTrPreview");
  if (!previewRoot) return;
  if (!doc) {
    previewRoot.innerHTML = "<p class=\"muted\">Select a Turkish newsletter document.</p>";
    return;
  }

  const collections = doc.newsletter?.news_collections || [];
  const collection = collections[0] || null;
  const variants = collection?.language_variants || [];
  const trVariant = variants.find((v) => String(v.language || "").toLowerCase() === "tr") || null;
  const trMarkdown = trVariant?.content_markdown || "";

  previewRoot.innerHTML = `
    <div class="panel-header">
      <h3>${escapeHtml(trVariant?.headline || "Turkish Newsletter")}</h3>
      <div class="panel-actions">
        <button class="pill-link" id="openTrInEditorBtn">Open in Editor</button>
        <button class="pill-link" id="openTrVersionStudioBtn">Version Studio</button>
      </div>
    </div>

    ${trVariant
      ? `<div class="nl-kv">
          <span>documentId</span><code>${escapeHtml(doc.id)}</code>
          <span>post date</span><span>${escapeHtml(doc.post_date)}</span>
          <span>tone</span><span>${escapeHtml(String(trVariant.tone || ""))}</span>
          <span>context</span><span>${escapeHtml(String(trVariant.context_level || ""))}</span>
          <span>post status</span><span>${escapeHtml(String(trVariant.post_status || ""))}</span>
        </div>
        <div class="nl-panel-soft">
          <h5>Final Version Preview (TR)</h5>
          <div class="nl-rendered">${renderMarkdownLite(trMarkdown)}</div>
        </div>`
      : `<p class="muted">No Turkish variant found in this document. Use Approve & Convert to TR.</p>`
    }
  `;

  document.getElementById("openTrInEditorBtn")?.addEventListener("click", async () => {
    state.selectedNewsletterDocId = doc.id;
    state.selectedLanguage = "tr";
    activateTab("newsletter");
    await refreshNewsletter();
  });

  document.getElementById("openTrVersionStudioBtn")?.addEventListener("click", async () => {
    state.selectedNewsletterDocId = doc.id;
    state.selectedLanguage = "tr";
    activateTab("versions");
    await refreshVersionStudio();
  });
}

function bindNewsActions() {
  const statusBtn = document.getElementById("newsStatusBtn");
  const clusterBtn = document.getElementById("newsClusterBtn");
  const backfillBtn = document.getElementById("newsBackfillBtn");
  const applyFiltersBtn = document.getElementById("newsFiltersApplyBtn");
  const resetFiltersBtn = document.getElementById("newsFiltersResetBtn");

  statusBtn.addEventListener("click", async () => {
    const articleId = document.getElementById("newsArticleIdInput").value.trim();
    const status = document.getElementById("newsStatusInput").value;
    if (!articleId) return;

    await fetchJson(`/articles/${encodeURIComponent(articleId)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    await refreshNews();
  });

  clusterBtn.addEventListener("click", async () => {
    const clusterId = document.getElementById("newsClusterIdInput").value.trim();
    const root = document.getElementById("newsClusterDetails");
    if (!clusterId) {
      root.innerHTML = "";
      return;
    }

    const cluster = await fetchJson(`/clusters/${encodeURIComponent(clusterId)}`);
    root.innerHTML = `<pre>${escapeHtml(JSON.stringify(cluster, null, 2))}</pre>`;
  });

  backfillBtn?.addEventListener("click", async () => {
    const statusEl = document.getElementById("newsBackfillStatus");
    const daysRaw = document.getElementById("newsBackfillDaysInput")?.value?.trim?.() || "3";
    const limitRaw = document.getElementById("newsBackfillLimitInput")?.value?.trim?.() || "150";
    const days = clampNumber(daysRaw, 0, 30);
    const limit = clampNumber(limitRaw, 1, 2000);

    backfillBtn.disabled = true;
    if (statusEl) statusEl.textContent = "Backfilling...";

    try {
      const result = await fetchJson("/articles/enrich/backfill", {
        method: "POST",
        body: JSON.stringify({ days, limit }),
      });
      if (statusEl) {
        statusEl.textContent = `Attempted ${result.attempted}, filled ${result.filled}, missing ${result.stillMissing}.`;
      }
      await refreshNews();
    } catch (error) {
      if (statusEl) statusEl.textContent = `Backfill failed: ${String(error)}`;
    } finally {
      backfillBtn.disabled = false;
    }
  });

  applyFiltersBtn?.addEventListener("click", async () => {
    setTableOffset("news", 0);
    await refreshNews();
  });

  resetFiltersBtn?.addEventListener("click", async () => {
    const trendPackInput = document.getElementById("newsTrendPackInput");
    const trendFlagInput = document.getElementById("newsTrendFlagInput");
    const jargonMinInput = document.getElementById("newsJargonMinInput");
    const jargonMaxInput = document.getElementById("newsJargonMaxInput");
    if (trendPackInput) trendPackInput.value = "";
    if (trendFlagInput) trendFlagInput.value = "";
    if (jargonMinInput) jargonMinInput.value = "";
    if (jargonMaxInput) jargonMaxInput.value = "";
    setTableOffset("news", 0);
    await refreshNews();
  });

  ["newsJargonMinInput", "newsJargonMaxInput"].forEach((id) => {
    document.getElementById(id)?.addEventListener("keydown", async (event) => {
      if (event.key !== "Enter") return;
      setTableOffset("news", 0);
      await refreshNews();
    });
  });
}

function bindLocalLlmActions() {
  const providerSelect = document.getElementById("localLlmProviderSelect");
  const modelSelect = document.getElementById("localLlmModelSelect");
  const syncModelForProvider = () => {
    const provider = String(providerSelect?.value || "local").trim().toLowerCase();
    if (!modelSelect) return;
    const options = Array.from(modelSelect.options || []);
    const preferred = LOCAL_LLM_PROVIDER_DEFAULT_MODEL[provider] || LOCAL_LLM_PROVIDER_DEFAULT_MODEL.local;
    const preferredOption = options.find((option) =>
      String(option.value || "") === preferred && String(option.dataset.provider || "") === provider,
    );
    const providerOption = options.find((option) => String(option.dataset.provider || "") === provider);
    const fallbackOption = options[0] || null;
    const nextOption = preferredOption || providerOption || fallbackOption;
    if (nextOption) {
      modelSelect.value = String(nextOption.value || "");
    }
  };
  const syncProviderForModel = () => {
    if (!providerSelect || !modelSelect) return;
    const selectedOption = modelSelect.options?.[modelSelect.selectedIndex] || null;
    const taggedProvider = selectedOption?.dataset?.provider ? String(selectedOption.dataset.provider) : "";
    if (taggedProvider === "local" || taggedProvider === "huggingface") {
      providerSelect.value = taggedProvider;
      return;
    }
    const model = String(modelSelect.value || "").trim();
    providerSelect.value = model.includes("/") ? "huggingface" : "local";
  };

  document.getElementById("localLlmLoadArticleBtn")?.addEventListener("click", async () => {
    const raw = document.getElementById("localLlmArticleIdInput")?.value?.trim?.() || "";
    const articleId = raw ? Number(raw) : null;
    if (!Number.isFinite(articleId)) return;
    state.selectedLocalLlmArticleId = articleId;
    await loadLocalLlmArticle(articleId);
    await refreshLocalLlm();
  });

  document.getElementById("localLlmArticleIdInput")?.addEventListener("keydown", async (event) => {
    if (event.key !== "Enter") return;
    const raw = document.getElementById("localLlmArticleIdInput")?.value?.trim?.() || "";
    const articleId = raw ? Number(raw) : null;
    if (!Number.isFinite(articleId)) return;
    state.selectedLocalLlmArticleId = articleId;
    await loadLocalLlmArticle(articleId);
    await refreshLocalLlm();
  });

  document.getElementById("localLlmSendPromptBtn")?.addEventListener("click", sendLocalLlmPrompt);
  document.getElementById("localLlmCreateSessionBtn")?.addEventListener("click", createLocalLlmSession);
  providerSelect?.addEventListener("change", syncModelForProvider);
  modelSelect?.addEventListener("change", syncProviderForModel);
  syncModelForProvider();
}

function bindLlmEditorActions() {
  const sourceInput = document.getElementById("llmEditorSourceInput");
  const chunkSelect = document.getElementById("llmEditorChunkIndex");
  const presetBtn = document.getElementById("llmEditorPreset3PagesBtn");
  const applyBtn = document.getElementById("llmEditorApplyToLocalBtn");
  const openBtn = document.getElementById("llmEditorOpenLocalTabBtn");

  sourceInput?.addEventListener("input", refreshLlmEditor);
  ["llmEditorMaxInputTokens", "llmEditorOverlapTokens", "llmEditorOutputTokens", "llmEditorTemperature"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", refreshLlmEditor);
    document.getElementById(id)?.addEventListener("change", refreshLlmEditor);
  });
  chunkSelect?.addEventListener("change", () => {
    state.llmEditor.selectedChunkIndex = clampNumber(chunkSelect.value, 0, Math.max(0, state.llmEditor.chunks.length - 1));
    renderLlmEditorChunkPreview();
  });

  presetBtn?.addEventListener("click", async () => {
    setLlmEditorPreset3Pages();
    await refreshLlmEditor();
  });
  applyBtn?.addEventListener("click", async () => {
    await applyLlmEditorToLocalLlm({ openLocalTab: false });
  });
  openBtn?.addEventListener("click", async () => {
    await applyLlmEditorToLocalLlm({ openLocalTab: true });
  });

  setLlmEditorPreset3Pages();
  refreshLlmEditor();
}

async function refreshObservability() {
  const metrics = await fetchJson("/system/metrics?days=14");
  renderCharts(metrics);
}

async function refreshConfig() {
  syncInternalAuthUi();
  try {
    const [configs, secrets] = await Promise.all([fetchJson("/system/config"), fetchJson("/system/secrets")]);
    renderTable("configTable", configs);
    renderTable("secretsTable", secrets);
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error);
    const configRoot = document.getElementById("configTable");
    const secretsRoot = document.getElementById("secretsTable");
    if (configRoot) configRoot.innerHTML = `<p class="muted">${escapeHtml(message)}</p>`;
    if (secretsRoot) secretsRoot.innerHTML = `<p class="muted">${escapeHtml(message)}</p>`;
  }
}

function bindAdminActions() {
  const configUpdateBtn = document.getElementById("configUpdateBtn");
  const secretSetBtn = document.getElementById("secretSetBtn");
  const secretClearBtn = document.getElementById("secretClearBtn");
  const internalAuthLoginBtn = document.getElementById("internalAuthLoginBtn");
  const internalAuthLogoutBtn = document.getElementById("internalAuthLogoutBtn");

  syncInternalAuthUi();

  internalAuthLoginBtn?.addEventListener("click", async () => {
    const username = document.getElementById("internalAuthUserInput")?.value?.trim?.() || "";
    const password = document.getElementById("internalAuthPassInput")?.value || "";
    if (!username || !password) {
      renderInternalAuthStatus("Provide internal auth username/password first.");
      return;
    }
    internalAuthLoginBtn.disabled = true;
    try {
      await loginInternalAuth(username, password);
      const passInput = document.getElementById("internalAuthPassInput");
      if (passInput) passInput.value = "";
      await refreshConfig();
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error);
      renderInternalAuthStatus(`Authentication failed: ${message}`);
      clearInternalAuthSession();
    } finally {
      internalAuthLoginBtn.disabled = false;
      syncInternalAuthUi();
    }
  });

  internalAuthLogoutBtn?.addEventListener("click", async () => {
    internalAuthLogoutBtn.disabled = true;
    await logoutInternalAuth();
    await refreshConfig();
    internalAuthLogoutBtn.disabled = false;
  });

  configUpdateBtn?.addEventListener("click", async () => {
    const key = document.getElementById("configKeyInput").value.trim();
    const value = document.getElementById("configValueInput").value;
    if (!key || !value) return;

    await fetchJson(`/system/config/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify({ value }),
    });
    await refreshConfig();
  });

  secretSetBtn?.addEventListener("click", async () => {
    const key = document.getElementById("secretKeyInput").value.trim();
    const value = document.getElementById("secretValueInput").value;
    if (!key || !value) return;

    await fetchJson(`/system/secrets/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify({ value }),
    });
    document.getElementById("secretValueInput").value = "";
    await refreshConfig();
  });

  secretClearBtn?.addEventListener("click", async () => {
    const key = document.getElementById("secretKeyInput").value.trim();
    if (!key) return;

    await fetchJson(`/system/secrets/${encodeURIComponent(key)}`, {
      method: "DELETE",
    });
    document.getElementById("secretValueInput").value = "";
    await refreshConfig();
  });
}

function parseJsonInput(value, fallbackValue) {
  const raw = (value || "").trim();
  if (!raw) return fallbackValue;
  try {
    return JSON.parse(raw);
  } catch {
    return fallbackValue;
  }
}

function parseCsvList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatSignedNumber(value, fractionDigits = 2) {
  if (value == null || Number.isNaN(Number(value))) return "";
  const number = Number(value);
  const formatted = number.toLocaleString("tr-TR", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  return number > 0 ? `+${formatted}` : formatted;
}

function cpoStatusChip(status) {
  const normalized = String(status || "").toLowerCase();
  const cls = normalized === "success"
    ? "status-authorized"
    : normalized === "partial"
      ? "status-draft"
      : normalized === "failed"
        ? "status-deleted"
        : "status-draft";
  return `<span class="status-chip ${cls}">${escapeHtml(normalized || "-")}</span>`;
}

function showCpoSourceEditorModal() {
  const modal = document.getElementById("cpoSourceEditorModal");
  modal?.classList.remove("hidden");
}

function hideCpoSourceEditorModal() {
  const modal = document.getElementById("cpoSourceEditorModal");
  modal?.classList.add("hidden");
}

function getFilteredCpoSourceItems(items = state.cpoSourceConfigs) {
  const tenantFilter = String(document.getElementById("cpoSourceTenantFilter")?.value || "").trim().toLowerCase();
  const searchFilter = String(document.getElementById("cpoSourceSearchFilter")?.value || "").trim().toLowerCase();
  const enabledOnly = Boolean(document.getElementById("cpoSourceEnabledOnly")?.checked);
  return (Array.isArray(items) ? items : []).filter((item) => {
    if (enabledOnly && !item?.enabled) return false;
    if (tenantFilter) {
      const tenant = String(item?.tenantId || "").toLowerCase();
      const cpoKey = String(item?.cpoKey || "").toLowerCase();
      if (!tenant.includes(tenantFilter) && !cpoKey.includes(tenantFilter)) return false;
    }
    if (searchFilter) {
      const haystack = [
        item?.cpoKey,
        item?.cpoName,
        item?.tenantId,
        item?.scraperKey,
        item?.sourceType,
        item?.targetUrlHint,
      ]
        .map((value) => String(value || "").toLowerCase())
        .join(" ");
      if (!haystack.includes(searchFilter)) return false;
    }
    return true;
  });
}

function renderCpoSourceFilterSummary(filteredCount, totalCount) {
  const summary = document.getElementById("cpoSourceFilterSummary");
  if (!summary) return;
  summary.textContent = `Showing ${Number(filteredCount || 0)} / ${Number(totalCount || 0)}`;
}

function populateCpoSourceForm(item) {
  if (!item) return;
  document.getElementById("cpoSourceCpoKeyInput").value = String(item.cpoKey || "");
  document.getElementById("cpoSourceNameInput").value = String(item.cpoName || "");
  document.getElementById("cpoSourceTenantInput").value = String(item.tenantId || item.cpoKey || "");
  document.getElementById("cpoSourceEnabledInput").value = item.enabled ? "true" : "false";
  document.getElementById("cpoSourcePriorityInput").value = String(item.priority ?? 100);
  document.getElementById("cpoSourceScraperKeyInput").value = String(item.scraperKey || item.cpoKey || "");
  document.getElementById("cpoSourceTypeInput").value = String(item.sourceType || "official");
  document.getElementById("cpoSourceTargetUrlInput").value = String(item.targetUrlHint || "");
  showCpoSourceEditorModal();
}

function renderCpoSourcesTable(items) {
  const tableKey = "cpoSources";
  const root = document.getElementById("cpoSourcesTable");
  if (!root) return;
  if (!items.length) {
    root.innerHTML = "<p class=\"muted\">No CPO source configuration found.</p>";
    return;
  }

  const formatScrapeTargetCell = (value) => {
    const text = String(value || "").trim();
    if (!text) return "<span class=\"muted\">To be found</span>";
    const label = text.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    return `<a href="${escapeHtml(text)}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`;
  };

  const sortAccessors = {
    priority: (item) => Number(item.priority || 0),
    tenantId: (item) => String(item.tenantId || ""),
    cpoKey: (item) => String(item.cpoKey || ""),
    cpoName: (item) => String(item.cpoName || ""),
    enabled: (item) => (item.enabled ? 1 : 0),
    scraperKey: (item) => String(item.scraperKey || ""),
    sourceType: (item) => String(item.sourceType || ""),
    targetUrlHint: (item) => String(item.targetUrlHint || ""),
    lastRunStatus: (item) => String(item.lastRunStatus || ""),
    lastRunAt: (item) => Date.parse(String(item.lastRunAt || "")) || 0,
    actions: (item) => String(item.cpoKey || ""),
  };
  const { items: pagedItems, page } = sortAndPaginateRows(items, tableKey, sortAccessors, "priority", "asc");
  const defaultSortDir = {
    priority: "asc",
    tenantId: "asc",
    cpoKey: "asc",
    cpoName: "asc",
    enabled: "desc",
    scraperKey: "asc",
    sourceType: "asc",
    targetUrlHint: "asc",
    lastRunStatus: "asc",
    lastRunAt: "desc",
    actions: "asc",
  };

  const body = pagedItems
    .map((item) => `
      <tr>
        <td class="mono">${escapeHtml(String(item.priority ?? ""))}</td>
        <td class="mono">${escapeHtml(String(item.tenantId || ""))}</td>
        <td class="mono">${escapeHtml(String(item.cpoKey || ""))}</td>
        <td>${escapeHtml(String(item.cpoName || ""))}</td>
        <td>
          <label class="inline-check">
            <input
              type="checkbox"
              data-cpo-source-enabled-checkbox
              data-cpo-key="${escapeHtml(String(item.cpoKey || ""))}"
              ${item.enabled ? "checked" : ""}
            />
            <span>${item.enabled ? "enabled" : "disabled"}</span>
          </label>
        </td>
        <td class="mono">${escapeHtml(String(item.scraperKey || ""))}</td>
        <td>${escapeHtml(String(item.sourceType || ""))}</td>
        <td>${formatScrapeTargetCell(item.targetUrlHint)}</td>
        <td>${item.lastRunStatus ? cpoStatusChip(item.lastRunStatus) : "-"}</td>
        <td>${item.lastRunAt ? escapeHtml(formatDateTime(item.lastRunAt)) : "-"}</td>
        <td>
          <div class="row table-actions">
            <button type="button" data-cpo-source-action="edit" data-cpo-key="${escapeHtml(String(item.cpoKey || ""))}">Edit</button>
            <button type="button" data-cpo-source-action="apply-enabled" data-cpo-key="${escapeHtml(String(item.cpoKey || ""))}">Apply</button>
          </div>
        </td>
      </tr>
    `)
    .join("");

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "CPO source configs" })}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th data-sort="priority" class="th-sort">priority${sortArrow(tableKey, "priority")}</th>
            <th data-sort="tenantId" class="th-sort">tenant${sortArrow(tableKey, "tenantId")}</th>
            <th data-sort="cpoKey" class="th-sort">cpo key${sortArrow(tableKey, "cpoKey")}</th>
            <th data-sort="cpoName" class="th-sort">name${sortArrow(tableKey, "cpoName")}</th>
            <th data-sort="enabled" class="th-sort">enabled${sortArrow(tableKey, "enabled")}</th>
            <th data-sort="scraperKey" class="th-sort">scraper key${sortArrow(tableKey, "scraperKey")}</th>
            <th data-sort="sourceType" class="th-sort">source type${sortArrow(tableKey, "sourceType")}</th>
            <th data-sort="targetUrlHint" class="th-sort">pricing page / api${sortArrow(tableKey, "targetUrlHint")}</th>
            <th data-sort="lastRunStatus" class="th-sort">last status${sortArrow(tableKey, "lastRunStatus")}</th>
            <th data-sort="lastRunAt" class="th-sort">last run${sortArrow(tableKey, "lastRunAt")}</th>
            <th data-sort="actions" class="th-sort">actions${sortArrow(tableKey, "actions")}</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(tableKey, column, defaultSortDir[column] || "asc");
      renderCpoSourcesTable(getFilteredCpoSourceItems());
    });
  });

  root.querySelectorAll(`button[data-page-prev="${tableKey}"]`).forEach((btn) => {
    btn.addEventListener("click", () => {
      const table = getTableState(tableKey);
      setTableOffset(tableKey, table.offset - table.limit);
      renderCpoSourcesTable(getFilteredCpoSourceItems());
    });
  });
  root.querySelectorAll(`button[data-page-next="${tableKey}"]`).forEach((btn) => {
    btn.addEventListener("click", () => {
      const table = getTableState(tableKey);
      setTableOffset(tableKey, table.offset + table.limit);
      renderCpoSourcesTable(getFilteredCpoSourceItems());
    });
  });

  root.querySelector("table")?.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-cpo-source-action]");
    if (!button) return;
    const cpoKey = String(button.dataset.cpoKey || "").trim().toLowerCase();
    if (!cpoKey) return;
    const action = String(button.dataset.cpoSourceAction || "");
    const item = state.cpoSourceConfigs.find((row) => String(row.cpoKey || "").toLowerCase() === cpoKey);
    if (!item) return;

    if (action === "edit") {
      populateCpoSourceForm(item);
      return;
    }

    if (action === "apply-enabled") {
      const row = button.closest("tr");
      const checkbox = row?.querySelector("input[data-cpo-source-enabled-checkbox]");
      const enabled = Boolean(checkbox?.checked);
      const originalLabel = button.textContent || "Apply";
      button.disabled = true;
      button.textContent = "Applying...";
      try {
        await fetchJson(`/cpo-pricing-engine/source-configs/${encodeURIComponent(cpoKey)}`, {
          method: "PUT",
          body: JSON.stringify({ enabled }),
        });
      } finally {
        if (button.isConnected) {
          button.disabled = false;
          button.textContent = originalLabel;
        }
      }
      await Promise.all([refreshCpoSources(), refreshCpoPipelinePlan()]);
      return;
    }
  });
}

async function refreshCpoSources() {
  const query = new URLSearchParams({
    includeDisabled: "true",
  });
  const payload = await fetchJson(`/cpo-pricing-engine/source-configs?${query.toString()}`);
  const items = Array.isArray(payload?.items) ? payload.items : [];
  state.cpoSourceConfigs = items;
  const filtered = getFilteredCpoSourceItems(items);
  renderCpoSourceFilterSummary(filtered.length, items.length);
  renderCpoSourcesTable(filtered);
}

function renderCpoSchedulerJobsTable(items) {
  const root = document.getElementById("cpoSchedulerJobsTable");
  if (!root) return;
  if (!Array.isArray(items) || !items.length) {
    root.innerHTML = "<p class=\"muted\">No scheduler jobs found.</p>";
    return;
  }
  root.innerHTML = `
    <div class="table">
      <table>
        <thead>
          <tr>
            <th>job</th>
            <th>cron (UTC)</th>
            <th>enabled</th>
            <th>running</th>
            <th>last run</th>
            <th>last success</th>
            <th>last duration</th>
            <th>last error</th>
            <th>actions</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((item) => `
            <tr data-scheduler-job-id="${escapeHtml(String(item.id || ""))}">
              <td>
                <strong>${escapeHtml(String(item.label || item.id || ""))}</strong>
                <div class="muted mono">${escapeHtml(String(item.id || ""))}</div>
                <div class="muted">${escapeHtml(String(item.description || ""))}</div>
              </td>
              <td>
                <input data-scheduler-expression value="${escapeHtml(String(item.expression || ""))}" />
              </td>
              <td>
                <label class="inline-check">
                  <input type="checkbox" data-scheduler-enabled ${item.enabled ? "checked" : ""} />
                  <span>${item.enabled ? "enabled" : "disabled"}</span>
                </label>
              </td>
              <td>
                ${item.running ? `<span class="status-chip status-draft">running</span>` : `<span class="status-chip status-authorized">idle</span>`}
                <div class="muted">${item.scheduled ? "scheduled" : "not scheduled"}</div>
              </td>
              <td class="mono">${item.lastRunAt ? escapeHtml(formatDateTime(item.lastRunAt)) : "-"}</td>
              <td class="mono">${item.lastSuccessAt ? escapeHtml(formatDateTime(item.lastSuccessAt)) : "-"}</td>
              <td class="mono">${item.lastDurationMs == null ? "-" : `${escapeHtml(String(item.lastDurationMs))}ms`}</td>
              <td>${escapeHtml(String(item.lastError || "-"))}</td>
              <td>
                <div class="row table-actions">
                  <button type="button" data-scheduler-action="apply">Apply</button>
                  <button type="button" data-scheduler-action="run-now">Run Now</button>
                </div>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelector("table")?.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-scheduler-action]");
    if (!button) return;
    const action = String(button.dataset.schedulerAction || "").trim();
    const row = button.closest("tr[data-scheduler-job-id]");
    const jobId = String(row?.dataset.schedulerJobId || "").trim();
    if (!jobId) return;
    const statusEl = document.getElementById("cpoSchedulerJobsStatus");
    if (action === "apply") {
      const expression = String(row?.querySelector("input[data-scheduler-expression]")?.value || "").trim();
      const enabled = Boolean(row?.querySelector("input[data-scheduler-enabled]")?.checked);
      button.disabled = true;
      try {
        if (statusEl) statusEl.textContent = `Updating ${jobId}...`;
        await fetchJson(`/scheduler/jobs/${encodeURIComponent(jobId)}`, {
          method: "PUT",
          body: JSON.stringify({ expression, enabled }),
        });
        if (statusEl) statusEl.textContent = `Updated ${jobId}.`;
      } catch (error) {
        if (statusEl) statusEl.textContent = `Update failed: ${String(error)}`;
      } finally {
        button.disabled = false;
      }
      await refreshCpoSchedulerJobs();
      return;
    }
    if (action === "run-now") {
      button.disabled = true;
      try {
        if (statusEl) statusEl.textContent = `Running ${jobId}...`;
        await fetchJson(`/scheduler/jobs/${encodeURIComponent(jobId)}/run`, {
          method: "POST",
        });
        if (statusEl) statusEl.textContent = `Run completed for ${jobId}.`;
      } catch (error) {
        if (statusEl) statusEl.textContent = `Run failed: ${String(error)}`;
      } finally {
        button.disabled = false;
      }
      await refreshCpoSchedulerJobs();
      if (jobId === "cpo_sources_hourly") {
        await Promise.all([refreshCpoSources(), refreshCpoPipelinePlan(), refreshCpoResults()]);
      }
      return;
    }
  });
}

async function refreshCpoSchedulerJobs() {
  const statusEl = document.getElementById("cpoSchedulerJobsStatus");
  try {
    if (statusEl) statusEl.textContent = "Loading scheduler jobs...";
    const payload = await fetchJson("/scheduler/jobs");
    const items = Array.isArray(payload?.items) ? payload.items : [];
    state.cpoSchedulerJobs = items;
    renderCpoSchedulerJobsTable(items);
    if (statusEl) statusEl.textContent = `Scheduler jobs: ${items.length}`;
  } catch (error) {
    if (statusEl) statusEl.textContent = `Failed to load scheduler jobs: ${String(error)}`;
    renderCpoSchedulerJobsTable([]);
  }
}

function renderCpoPipelinePlan(plan) {
  const root = document.getElementById("cpoPipelinePlanSummary");
  if (!root) return;
  const tenants = Array.isArray(plan?.tenants) ? plan.tenants : [];
  const sourceConfigs = Array.isArray(plan?.sourceConfigs) ? plan.sourceConfigs : [];
  const tenantRows = tenants.length
    ? tenants.map((tenant) => `
      <tr>
        <td class="mono">${escapeHtml(String(tenant.tenantId || ""))}</td>
        <td>${escapeHtml(String((tenant.cpoKeys || []).join(", ")))}</td>
        <td class="mono">${escapeHtml(String((tenant.cpoKeys || []).length))}</td>
      </tr>
    `).join("")
    : `<tr><td colspan="3" class="muted">No enabled source in plan.</td></tr>`;

  root.innerHTML = `
    <div class="cards x-preview-cards">
      <div class="card"><strong>Enabled Sources</strong><div>${escapeHtml(String(plan?.totalEnabledSources || 0))}</div></div>
      <div class="card"><strong>Tenants</strong><div>${escapeHtml(String(tenants.length))}</div></div>
      <div class="card"><strong>Generated At</strong><div>${escapeHtml(formatDateTime(plan?.generatedAt || ""))}</div></div>
    </div>
    <div class="table">
      <table>
        <thead>
          <tr>
            <th>tenant</th>
            <th>cpo keys</th>
            <th>count</th>
          </tr>
        </thead>
        <tbody>${tenantRows}</tbody>
      </table>
    </div>
    <details>
      <summary>Source configs in plan (${sourceConfigs.length})</summary>
      ${renderJsonPre(sourceConfigs)}
    </details>
  `;
}

async function refreshCpoPipelinePlan() {
  const tenantIds = parseCsvList(document.getElementById("cpoPipelineTenantIdsInput")?.value || "");
  const cpoKeys = parseCsvList(document.getElementById("cpoPipelineCpoKeysInput")?.value || "");
  const query = new URLSearchParams({
    includeDisabled: "false",
  });
  if (tenantIds.length) query.set("tenantIds", tenantIds.join(","));
  if (cpoKeys.length) query.set("cpoKeys", cpoKeys.join(","));
  const plan = await fetchJson(`/cpo-pricing-engine/pipeline/sources/plan?${query.toString()}`);
  renderCpoPipelinePlan(plan);
}

function renderCpoPipelineRunResult(payload) {
  const tenantRoot = document.getElementById("cpoPipelineTenantResults");
  const sourceRoot = document.getElementById("cpoPipelineSourceResults");
  const rawRoot = document.getElementById("cpoPipelineRawOutput");
  const run = payload?.run || {};
  const tenantRows = Array.isArray(run.tenants) ? run.tenants : [];
  const sourceRows = Array.isArray(run.sources) ? run.sources : [];

  if (tenantRoot) {
    tenantRoot.innerHTML = tenantRows.length
      ? `<div class="table"><table>
          <thead><tr><th>tenant</th><th>requested</th><th>scraped</th><th>persisted</th><th>failed</th><th>partial</th><th>notifications</th><th>changed lines</th><th>net delta (TL/kWh)</th></tr></thead>
          <tbody>
            ${tenantRows.map((row) => `
              <tr>
                <td class="mono">${escapeHtml(String(row.tenantId || ""))}</td>
                <td class="mono">${escapeHtml(String(row.requested || 0))}</td>
                <td class="mono">${escapeHtml(String(row.scraped || 0))}</td>
                <td class="mono">${escapeHtml(String(row.persisted || 0))}</td>
                <td class="mono">${escapeHtml(String(row.failed || 0))}</td>
                <td class="mono">${escapeHtml(String(row.partial || 0))}</td>
                <td class="mono">${escapeHtml(String(row.notifications || 0))}</td>
                <td class="mono">${escapeHtml(String(row.changedLines || 0))}</td>
                <td class="mono">${escapeHtml(formatSignedNumber(row.netDeltaTlPerKwh || 0))}</td>
              </tr>
            `).join("")}
          </tbody>
        </table></div>`
      : "<p class=\"muted\">No tenant summary.</p>";
  }

  if (sourceRoot) {
    sourceRoot.innerHTML = sourceRows.length
      ? `<div class="table"><table>
          <thead><tr><th>tenant</th><th>cpo</th><th>status</th><th>persisted</th><th>notifications</th><th>changed lines</th><th>max %</th><th>net delta</th><th>error</th></tr></thead>
          <tbody>
            ${sourceRows.map((row) => `
              <tr>
                <td class="mono">${escapeHtml(String(row.tenantId || ""))}</td>
                <td class="mono">${escapeHtml(String(row.cpoKey || ""))}</td>
                <td>${cpoStatusChip(row.status)}</td>
                <td class="mono">${row.persisted ? "yes" : "no"}</td>
                <td class="mono">${escapeHtml(String(row.notifications || 0))}</td>
                <td class="mono">${escapeHtml(String(row.changedLines || 0))}</td>
                <td class="mono">${row.maxAbsoluteDeltaPercent == null ? "-" : `${formatSignedNumber(row.maxAbsoluteDeltaPercent)}%`}</td>
                <td class="mono">${escapeHtml(formatSignedNumber(row.netDeltaTlPerKwh || 0))}</td>
                <td>${escapeHtml(String(row.error || ""))}</td>
              </tr>
            `).join("")}
          </tbody>
        </table></div>`
      : "<p class=\"muted\">No source summary.</p>";
  }

  if (rawRoot) {
    rawRoot.value = JSON.stringify(payload, null, 2);
  }
}

async function runCpoPipelineFromSources() {
  const runBtn = document.getElementById("cpoPipelineRunBtn");
  const statusEl = document.getElementById("cpoPipelineRunStatus");
  const tenantIds = parseCsvList(document.getElementById("cpoPipelineTenantIdsInput")?.value || "");
  const cpoKeys = parseCsvList(document.getElementById("cpoPipelineCpoKeysInput")?.value || "");
  const scraperConcurrency = clampNumber(document.getElementById("cpoPipelineScraperConcurrencyInput")?.value || 4, 1, 32);
  const aggregatorConcurrency = clampNumber(document.getElementById("cpoPipelineAggregatorConcurrencyInput")?.value || 2, 1, 16);
  const timeoutMs = clampNumber(document.getElementById("cpoPipelineTimeoutInput")?.value || 120000, 5000, 900000);
  const strictInvariants = Boolean(document.getElementById("cpoPipelineStrictInput")?.checked);

  if (runBtn) runBtn.disabled = true;
  if (statusEl) statusEl.textContent = "Running CPO pricing pipeline...";
  try {
    const payload = await fetchJson("/cpo-pricing-engine/pipeline/sources/run", {
      method: "POST",
      timeoutMs,
      body: JSON.stringify({
        tenantIds,
        cpoKeys,
        scraperConcurrency,
        aggregatorConcurrency,
        timeoutMs,
        strictInvariants,
      }),
    });
    renderCpoPipelineRunResult(payload);
    if (statusEl) {
      const run = payload?.run || {};
      statusEl.textContent = `Completed: requested=${run.totalRequested || 0} persisted=${run.totalPersisted || 0} failed=${run.totalFailed || 0}`;
    }
    await Promise.all([refreshCpoSources(), refreshCpoResults(), refreshCpoPipelinePlan()]);
  } catch (error) {
    if (statusEl) statusEl.textContent = `Pipeline failed: ${String(error instanceof Error ? error.message : error)}`;
  } finally {
    if (runBtn) runBtn.disabled = false;
  }
}

function showCpoResultModal(title, bodyHtml) {
  const modal = document.getElementById("cpoResultModal");
  const titleEl = document.getElementById("cpoResultModalTitle");
  const bodyEl = document.getElementById("cpoResultModalBody");
  if (!modal || !bodyEl) return;
  if (titleEl) titleEl.textContent = String(title || "CPO Comparison");
  bodyEl.innerHTML = bodyHtml;
  modal.classList.remove("hidden");
}

function hideCpoResultModal() {
  const modal = document.getElementById("cpoResultModal");
  const bodyEl = document.getElementById("cpoResultModalBody");
  modal?.classList.add("hidden");
  if (bodyEl) bodyEl.innerHTML = "";
}

function renderCpoResultsTable(items) {
  const tableKey = "cpoResults";
  const root = document.getElementById("cpoResultsTable");
  if (!root) return;
  if (!items.length) {
    root.innerHTML = "<p class=\"muted\">No CPO result data available.</p>";
    return;
  }

  const formatPricingUrlCell = (value) => {
    const text = String(value || "").trim();
    if (!text) return "<span class=\"muted\">To be found</span>";
    const label = text.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    return `<a href="${escapeHtml(text)}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`;
  };

  const formatPriceCell = (value, unit) => {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return "-";
    const formatted = new Intl.NumberFormat("tr-TR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(number);
    return `${formatted} ${escapeHtml(String(unit || "TL/kWh"))}`;
  };

  const sortAccessors = {
    cpoName: (item) => `${String(item.cpoName || "")} ${String(item.cpoKey || "")}`.trim(),
    legalNameShort: (item) => String(item.legalNameShort || ""),
    pricingUrl: (item) => String(item.pricingUrl || ""),
    productName: (item) => String(item.productName || ""),
    productCategory: (item) => String(item.productCategory || ""),
    productDescription: (item) => String(item.productDescription || ""),
    priceTlPerKwh: (item) => Number(item.priceTlPerKwh ?? Number.NaN),
    notesSummary: (item) => String(item.notesSummary || ""),
    status: (item) => `${item.enabled ? "1" : "0"} ${String(item.lastRunStatus || "")}`,
    actions: (item) => `${String(item.cpoKey || "")}:${String(item.productId || "")}`,
  };
  const { items: pagedItems, page } = sortAndPaginateRows(items, tableKey, sortAccessors, "cpoName", "asc");
  const defaultSortDir = {
    cpoName: "asc",
    legalNameShort: "asc",
    pricingUrl: "asc",
    productName: "asc",
    productCategory: "asc",
    productDescription: "asc",
    priceTlPerKwh: "asc",
    notesSummary: "asc",
    status: "desc",
    actions: "asc",
  };

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "CPO results" })}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th data-sort="cpoName" class="th-sort">Operatör / Marka${sortArrow(tableKey, "cpoName")}</th>
            <th data-sort="legalNameShort" class="th-sort">Legal Unvan (kısaltılmış)${sortArrow(tableKey, "legalNameShort")}</th>
            <th data-sort="pricingUrl" class="th-sort">Fiyatlandırma URL${sortArrow(tableKey, "pricingUrl")}</th>
            <th data-sort="productName" class="th-sort">Product${sortArrow(tableKey, "productName")}</th>
            <th data-sort="productCategory" class="th-sort">Category${sortArrow(tableKey, "productCategory")}</th>
            <th data-sort="productDescription" class="th-sort">Product Description${sortArrow(tableKey, "productDescription")}</th>
            <th data-sort="priceTlPerKwh" class="th-sort">Fiyat / Birim${sortArrow(tableKey, "priceTlPerKwh")}</th>
            <th data-sort="notesSummary" class="th-sort">Notlar / Ek Ücretler${sortArrow(tableKey, "notesSummary")}</th>
            <th data-sort="status" class="th-sort">Durum${sortArrow(tableKey, "status")}</th>
            <th data-sort="actions" class="th-sort">actions${sortArrow(tableKey, "actions")}</th>
          </tr>
        </thead>
        <tbody>
          ${pagedItems.map((item) => `
            <tr>
              <td>
                <strong>${escapeHtml(String(item.cpoName || ""))}</strong>
                <div class="muted mono">${escapeHtml(String(item.cpoKey || ""))}</div>
              </td>
              <td>${escapeHtml(String(item.legalNameShort || "-"))}</td>
              <td>${formatPricingUrlCell(item.pricingUrl)}</td>
              <td>
                <strong>${escapeHtml(String(item.productName || "-"))}</strong>
                <div class="muted mono">${escapeHtml(String(item.productId || ""))}</div>
              </td>
              <td>
                ${escapeHtml(String(item.productCategory || "-"))}
                <div class="muted">${escapeHtml(String(item.categoryName || "-"))}</div>
              </td>
              <td>${escapeHtml(String(item.productDescription || "-"))}</td>
              <td class="mono">${formatPriceCell(item.priceTlPerKwh, item.unit)}</td>
              <td>${escapeHtml(String(item.notesSummary || "-"))}</td>
              <td>
                ${item.enabled ? `<span class="status-chip status-authorized">enabled</span>` : `<span class="status-chip status-deleted">disabled</span>`}
                <div>${item.lastRunStatus ? cpoStatusChip(item.lastRunStatus) : "-"}</div>
              </td>
              <td><button type="button" data-cpo-result-action="comparison" data-cpo-key="${escapeHtml(item.cpoKey)}">Latest Comparison</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(tableKey, column, defaultSortDir[column] || "asc");
      renderCpoResultsTable(state.cpoLatestResults || []);
    });
  });

  root.querySelectorAll(`button[data-page-prev="${tableKey}"]`).forEach((btn) => {
    btn.addEventListener("click", () => {
      const table = getTableState(tableKey);
      setTableOffset(tableKey, table.offset - table.limit);
      renderCpoResultsTable(state.cpoLatestResults || []);
    });
  });
  root.querySelectorAll(`button[data-page-next="${tableKey}"]`).forEach((btn) => {
    btn.addEventListener("click", () => {
      const table = getTableState(tableKey);
      setTableOffset(tableKey, table.offset + table.limit);
      renderCpoResultsTable(state.cpoLatestResults || []);
    });
  });

  root.querySelector("table")?.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-cpo-result-action]");
    if (!button) return;
    const action = String(button.dataset.cpoResultAction || "");
    const cpoKey = String(button.dataset.cpoKey || "").trim().toLowerCase();
    if (action !== "comparison" || !cpoKey) return;
    showCpoResultModal(`${cpoKey} - Latest Comparison`, "<p class=\"muted\">Loading comparison...</p>");
    try {
      const data = await fetchJson(`/cpo-pricing-engine/cpos/${encodeURIComponent(cpoKey)}/comparison/latest`);
      showCpoResultModal(`${cpoKey} - Latest Comparison`, renderJsonPre(data));
    } catch (error) {
      showCpoResultModal(`${cpoKey} - Latest Comparison`, `<p class="muted">Comparison fetch failed: ${escapeHtml(String(error))}</p>`);
    }
  });
}

function renderCpoNotificationsTable(items) {
  const tableKey = "cpoNotifications";
  const root = document.getElementById("cpoNotificationsTable");
  if (!root) return;
  if (!items.length) {
    root.innerHTML = "<p class=\"muted\">No open notifications.</p>";
    return;
  }

  const sortAccessors = {
    createdAt: (item) => Date.parse(String(item.createdAt || "")) || 0,
    cpoKey: (item) => String(item.cpoKey || ""),
    level: (item) => String(item.level || ""),
    title: (item) => String(item.title || ""),
    message: (item) => String(item.message || ""),
    action: (item) => String(item.id || ""),
  };
  const { items: pagedItems, page } = sortAndPaginateRows(items, tableKey, sortAccessors, "createdAt", "desc");
  const defaultSortDir = {
    createdAt: "desc",
    cpoKey: "asc",
    level: "asc",
    title: "asc",
    message: "asc",
    action: "asc",
  };

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "Open notifications" })}
    <div class="table">
      <table>
        <thead>
          <tr>
            <th data-sort="createdAt" class="th-sort">created${sortArrow(tableKey, "createdAt")}</th>
            <th data-sort="cpoKey" class="th-sort">cpo${sortArrow(tableKey, "cpoKey")}</th>
            <th data-sort="level" class="th-sort">level${sortArrow(tableKey, "level")}</th>
            <th data-sort="title" class="th-sort">title${sortArrow(tableKey, "title")}</th>
            <th data-sort="message" class="th-sort">message${sortArrow(tableKey, "message")}</th>
            <th data-sort="action" class="th-sort">action${sortArrow(tableKey, "action")}</th>
          </tr>
        </thead>
        <tbody>
          ${pagedItems.map((item) => `
            <tr>
              <td class="mono">${escapeHtml(formatDateTime(item.createdAt))}</td>
              <td class="mono">${escapeHtml(String(item.cpoKey || ""))}</td>
              <td>${escapeHtml(String(item.level || ""))}</td>
              <td>${escapeHtml(String(item.title || ""))}</td>
              <td>${escapeHtml(String(item.message || ""))}</td>
              <td><button type="button" data-cpo-notification-ack="${escapeHtml(String(item.id || ""))}">Acknowledge</button></td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(tableKey, column, defaultSortDir[column] || "asc");
      renderCpoNotificationsTable(state.cpoNotifications || []);
    });
  });

  root.querySelectorAll(`button[data-page-prev="${tableKey}"]`).forEach((btn) => {
    btn.addEventListener("click", () => {
      const table = getTableState(tableKey);
      setTableOffset(tableKey, table.offset - table.limit);
      renderCpoNotificationsTable(state.cpoNotifications || []);
    });
  });
  root.querySelectorAll(`button[data-page-next="${tableKey}"]`).forEach((btn) => {
    btn.addEventListener("click", () => {
      const table = getTableState(tableKey);
      setTableOffset(tableKey, table.offset + table.limit);
      renderCpoNotificationsTable(state.cpoNotifications || []);
    });
  });

  root.querySelector("table")?.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-cpo-notification-ack]");
    if (!button) return;
    const notificationId = String(button.dataset.cpoNotificationAck || "").trim();
    if (!notificationId) return;
    await fetchJson(`/cpo-pricing-engine/notifications/${encodeURIComponent(notificationId)}/ack`, {
      method: "POST",
    });
    await refreshCpoResults();
  });
}

async function refreshCpoResults() {
  const tenantId = document.getElementById("cpoResultsTenantFilter")?.value?.trim?.() || "";
  const cpoFilter = parseCsvList(document.getElementById("cpoResultsCpoFilter")?.value || "");
  const includeDisabled = Boolean(document.getElementById("cpoResultsIncludeDisabled")?.checked);

  const query = new URLSearchParams({
    includeDisabled: includeDisabled ? "true" : "false",
  });
  if (tenantId) query.set("tenantId", tenantId);
  if (cpoFilter.length) query.set("cpoKeys", cpoFilter.join(","));
  const latest = await fetchJson(`/cpo-pricing-engine/results/latest?${query.toString()}`);
  const resultItems = Array.isArray(latest?.items) ? latest.items : [];
  state.cpoLatestResults = resultItems;
  renderCpoResultsTable(resultItems);

  const notificationsQuery = new URLSearchParams({
    includeAcknowledged: "false",
  });
  if (cpoFilter.length === 1) notificationsQuery.set("cpoKey", cpoFilter[0]);
  const notificationsPayload = await fetchJson(`/cpo-pricing-engine/notifications?${notificationsQuery.toString()}`);
  let notifications = Array.isArray(notificationsPayload?.items) ? notificationsPayload.items : [];
  if (tenantId) {
    const allowedCpos = new Set(resultItems.map((item) => String(item.cpoKey || "").toLowerCase()));
    notifications = notifications.filter((item) => allowedCpos.has(String(item.cpoKey || "").toLowerCase()));
  }
  state.cpoNotifications = notifications;
  renderCpoNotificationsTable(notifications);
}

function bindCpoSourceActions() {
  const cpoKeyInput = document.getElementById("cpoSourceCpoKeyInput");
  const tenantInput = document.getElementById("cpoSourceTenantInput");
  const syncTenantFromCpo = () => {
    const cpoKey = String(cpoKeyInput?.value || "").trim().toLowerCase();
    if (tenantInput) {
      tenantInput.value = cpoKey;
    }
  };
  cpoKeyInput?.addEventListener("input", syncTenantFromCpo);
  syncTenantFromCpo();

  document.getElementById("cpoSourceOpenEditorBtn")?.addEventListener("click", () => {
    document.getElementById("cpoSourceCpoKeyInput").value = "";
    document.getElementById("cpoSourceNameInput").value = "";
    document.getElementById("cpoSourceTenantInput").value = "";
    document.getElementById("cpoSourceEnabledInput").value = "true";
    document.getElementById("cpoSourcePriorityInput").value = "100";
    document.getElementById("cpoSourceScraperKeyInput").value = "";
    document.getElementById("cpoSourceTypeInput").value = "official";
    document.getElementById("cpoSourceTargetUrlInput").value = "";
    showCpoSourceEditorModal();
  });

  ["cpoSourceTenantFilter", "cpoSourceSearchFilter"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", () => {
      const filtered = getFilteredCpoSourceItems();
      renderCpoSourceFilterSummary(filtered.length, state.cpoSourceConfigs.length);
      renderCpoSourcesTable(filtered);
    });
  });
  document.getElementById("cpoSourceEnabledOnly")?.addEventListener("change", () => {
    const filtered = getFilteredCpoSourceItems();
    renderCpoSourceFilterSummary(filtered.length, state.cpoSourceConfigs.length);
    renderCpoSourcesTable(filtered);
  });

  document.getElementById("cpoSourceRefreshBtn")?.addEventListener("click", async () => {
    await refreshCpoSources();
    await refreshCpoPipelinePlan();
  });
  document.getElementById("cpoSourceApplyBtn")?.addEventListener("click", async () => {
    const cpoKey = document.getElementById("cpoSourceCpoKeyInput")?.value?.trim?.()?.toLowerCase();
    if (!cpoKey) return;
    const payload = {
      cpoName: document.getElementById("cpoSourceNameInput")?.value?.trim?.() || undefined,
      enabled: (document.getElementById("cpoSourceEnabledInput")?.value || "true") === "true",
      priority: clampNumber(document.getElementById("cpoSourcePriorityInput")?.value || 100, 0, 100000),
      scraperKey: document.getElementById("cpoSourceScraperKeyInput")?.value?.trim?.()?.toLowerCase() || undefined,
      sourceType: document.getElementById("cpoSourceTypeInput")?.value || undefined,
      targetUrlHint: document.getElementById("cpoSourceTargetUrlInput")?.value?.trim?.() || null,
    };
    await fetchJson(`/cpo-pricing-engine/source-configs/${encodeURIComponent(cpoKey)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    await Promise.all([refreshCpoSources(), refreshCpoPipelinePlan(), refreshCpoResults()]);
    hideCpoSourceEditorModal();
  });
}

function bindCpoPipelineActions() {
  document.getElementById("cpoPipelinePlanBtn")?.addEventListener("click", refreshCpoPipelinePlan);
  document.getElementById("cpoPipelineRunBtn")?.addEventListener("click", runCpoPipelineFromSources);
  document.getElementById("cpoSchedulerJobsRefreshBtn")?.addEventListener("click", refreshCpoSchedulerJobs);
}

function bindCpoResultActions() {
  document.getElementById("cpoResultsRefreshBtn")?.addEventListener("click", refreshCpoResults);
}

function bindSourceActions() {
  const sourceSaveBtn = document.getElementById("sourceSaveBtn");
  const sourceToggleBtn = document.getElementById("sourceToggleBtn");
  const sourceDeleteBtn = document.getElementById("sourceDeleteBtn");
  const sourceTestBtn = document.getElementById("sourceTestBtn");

  sourceSaveBtn.addEventListener("click", async () => {
    const sourceId = document.getElementById("sourceIdInput").value.trim();
    const sourceType = document.getElementById("sourceTypeInput").value;
    const name = document.getElementById("sourceNameInput").value.trim();
    const priority = clampNumber(document.getElementById("sourcePriorityInput").value || 100, 0, 100000);
    const pollingMinutes = Number(document.getElementById("sourcePollingInput").value || 1440);
    const enabled = document.getElementById("sourceEnabledInput").value === "true";
    const tagsJson = parseJsonInput(document.getElementById("sourceTagsInput").value, []);
    const configJson = parseJsonInput(document.getElementById("sourceConfigInput").value, {});
    const authUpdate = Boolean(document.getElementById("sourceAuthUpdateInput")?.checked);
    const authJson = authUpdate ? parseJsonInput(document.getElementById("sourceAuthInput").value, null) : undefined;

    if (!name) return;

    const payload = {
      sourceType,
      name,
      enabled,
      priority,
      pollingMinutes,
      tagsJson,
      configJson,
      ...(authJson === undefined ? {} : { authJson }),
    };

    if (sourceId) {
      await fetchJson(`/sources/${encodeURIComponent(sourceId)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    } else {
      await fetchJson("/sources", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    await refreshSources();
  });

  sourceToggleBtn.addEventListener("click", async () => {
    const sourceId = document.getElementById("sourceToggleIdInput").value.trim();
    const enabled = document.getElementById("sourceToggleEnabledInput").value;
    if (!sourceId) return;

    await fetchJson(`/sources/${encodeURIComponent(sourceId)}/toggle?enabled=${encodeURIComponent(enabled)}`, {
      method: "POST",
    });
    await refreshSources();
  });

  sourceDeleteBtn.addEventListener("click", async () => {
    const sourceId = document.getElementById("sourceDeleteIdInput").value.trim();
    if (!sourceId) return;

    await fetchJson(`/sources/${encodeURIComponent(sourceId)}`, {
      method: "DELETE",
    });
    await refreshSources();
  });

  sourceTestBtn?.addEventListener("click", async () => {
    const statusEl = document.getElementById("sourceTestStatus");
    const sourceId = document.getElementById("sourceIdInput").value.trim();
    const sourceType = document.getElementById("sourceTypeInput").value;
    const name = document.getElementById("sourceNameInput").value.trim();
    const configJson = parseJsonInput(document.getElementById("sourceConfigInput").value, {});
    const limit = clampNumber(document.getElementById("sourceTestLimitInput")?.value || 20, 1, 100);

    sourceTestBtn.disabled = true;
    if (statusEl) statusEl.textContent = "Testing source connector...";

    try {
      const payload = {
        ...(sourceId ? { sourceId: Number(sourceId) } : {}),
        sourceType,
        name,
        configJson,
        limit,
      };
      const result = await fetchJson("/sources/test-scrape", {
        method: "POST",
        body: JSON.stringify(payload),
        timeoutMs: 60000,
      });
      renderSourceSignalPreview(result);
      if (statusEl) {
        statusEl.textContent = `Fetched=${result.fetchedCount ?? 0} accepted=${result.acceptedCount ?? 0} rejected=${result.rejectedCount ?? 0}`;
      }
    } catch (error) {
      if (statusEl) statusEl.textContent = `Test failed: ${String(error)}`;
      renderSourceSignalPreview(null);
    } finally {
      sourceTestBtn.disabled = false;
    }
  });
}

function bindXUserActions() {
  const saveBtn = document.getElementById("xUserSaveBtn");
  const deleteBtn = document.getElementById("xUserDeleteBtn");
  const previewBtn = document.getElementById("xPreviewBtn");

  saveBtn?.addEventListener("click", async () => {
    const sourceId = document.getElementById("xSourceIdInput").value.trim();
    const priority = clampNumber(document.getElementById("xSourcePriorityInput").value || 50, 0, 100000);
    const enabled = document.getElementById("xSourceEnabledInput").value === "true";
    const name = document.getElementById("xSourceNameInput").value.trim();
    const handle = extractXHandle(document.getElementById("xHandleInput").value);
    const limit = clampNumber(document.getElementById("xLimitInput").value || 10, 1, 100);
    const pollingMinutes = clampNumber(document.getElementById("xPollingInput").value || 60, 1, 43200);
    const tagsJson = parseJsonInput(document.getElementById("xTagsInput").value, []);

    if (!name) return;

    const payload = {
      sourceType: "x",
      name,
      enabled,
      priority,
      pollingMinutes,
      tagsJson,
      configJson: { handle, limit },
      authJson: null,
    };

    if (sourceId) {
      await fetchJson(`/sources/${encodeURIComponent(sourceId)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    } else {
      await fetchJson("/sources", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }

    await Promise.all([refreshXUsers(), refreshSources()]);
  });

  deleteBtn?.addEventListener("click", async () => {
    const sourceId = document.getElementById("xUserDeleteIdInput").value.trim();
    if (!sourceId) return;
    await fetchJson(`/sources/${encodeURIComponent(sourceId)}`, { method: "DELETE" });
    await Promise.all([refreshXUsers(), refreshSources()]);
  });

  previewBtn?.addEventListener("click", async () => {
    const limit = clampNumber(document.getElementById("xPreviewLimitInput").value || 10, 1, 100);
    const perUser = clampNumber(document.getElementById("xPreviewPerUserInput").value || 10, 1, 100);

    const root = document.getElementById("xPreviewOutput");
    if (root) {
      root.innerHTML = "<p class=\"muted\">Fetching X posts…</p>";
    }

    const query = new URLSearchParams({ limit: String(limit), perUser: String(perUser) });
    const data = await fetchJson(`/x/preview?${query.toString()}`);
    renderXPreview(data);
  });
}

async function refreshLogs() {
  const tableKey = "logs";
  const table = getTableState(tableKey);
  const level = document.getElementById("logsLevel")?.value || "";
  const limit = clampNumber(document.getElementById("logsLimit")?.value || 100, 1, 1000);
  const runId = document.getElementById("logsRunId")?.value?.trim?.() || "";

  const filterKey = `${runId}|${level}`;
  if (table.filterKey !== filterKey) {
    table.filterKey = filterKey;
    table.offset = 0;
  }
  table.limit = limit;

  const query = new URLSearchParams({
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "ts"),
    sortDir: String(table.sortDir || "desc"),
  });
  if (level) query.set("level", level);
  if (runId) query.set("runId", runId);

  const page = await fetchJson(`/system/logs/page?${query.toString()}`);
  renderLogsTable(page);
}

function extractSignalCounts(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { accepted: 0, rejected: 0 };
  }
  const acceptedRaw = Number(payload.signalAcceptedCount ?? payload.signal_accepted_count ?? 0);
  const rejectedRaw = Number(payload.signalRejectedCount ?? payload.signal_rejected_count ?? 0);
  const accepted = Number.isFinite(acceptedRaw) ? Math.max(0, acceptedRaw) : 0;
  const rejected = Number.isFinite(rejectedRaw) ? Math.max(0, rejectedRaw) : 0;
  return { accepted, rejected };
}

function renderLogsTable(page) {
  const root = document.getElementById("logsTable");
  if (!root) return;

  const tableKey = "logs";
  const items = Array.isArray(page?.items) ? page.items : [];
  if (!items.length) {
    root.innerHTML = "<p class=\"muted\">No logs.</p>";
    return;
  }

  const signalTotals = items.reduce((acc, row) => {
    const counts = extractSignalCounts(row.payloadJson);
    return {
      accepted: acc.accepted + counts.accepted,
      rejected: acc.rejected + counts.rejected,
    };
  }, { accepted: 0, rejected: 0 });

  root.innerHTML = `
    ${renderPager(tableKey, page, { label: "Logs" })}
    <div class="cards x-preview-cards">
      <div class="card"><strong>Signal Accepted</strong><div>${escapeHtml(String(signalTotals.accepted))}</div></div>
      <div class="card"><strong>Signal Rejected</strong><div>${escapeHtml(String(signalTotals.rejected))}</div></div>
    </div>
    <div class="table">
      <table>
        <thead>
          <tr>
            <th data-sort="ts" class="th-sort">ts${sortArrow(tableKey, "ts")}</th>
            <th>level</th>
            <th>step</th>
            <th>message</th>
            <th>signal+</th>
            <th>signal-</th>
            <th>duration</th>
            <th>runId</th>
            <th>payload</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((row) => {
            const signalCounts = extractSignalCounts(row.payloadJson);
            return `
              <tr>
                <td class="mono">${escapeHtml(formatDateTime(row.ts))}</td>
                <td>${escapeHtml(String(row.level || ""))}</td>
                <td>${escapeHtml(String(row.step || ""))}</td>
                <td>${escapeHtml(truncateText(String(row.message || ""), 220))}</td>
                <td class="mono">${signalCounts.accepted ? escapeHtml(String(signalCounts.accepted)) : ""}</td>
                <td class="mono">${signalCounts.rejected ? escapeHtml(String(signalCounts.rejected)) : ""}</td>
                <td class="mono">${escapeHtml(row.durationMs != null ? `${row.durationMs}ms` : "")}</td>
                <td class="mono">${escapeHtml(truncateText(String(row.runId || ""), 16))}</td>
                <td>${row.payloadJson != null ? `<details><summary>json</summary>${renderJsonPre(row.payloadJson)}</details>` : ""}</td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(tableKey, column, "desc");
      await refreshLogs();
    });
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset - tableState.limit);
      await refreshLogs();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(tableKey);
      setTableOffset(tableKey, tableState.offset + tableState.limit);
      await refreshLogs();
    });
  });
}

function renderArticleTraceCards(news, variant) {
  const articles = news || [];
  if (!articles.length) {
    return "<p>No source articles in this collection.</p>";
  }

  return articles
    .map((article, index) => {
      const trace = computeArticleTrace(article, variant);
      const url = String(article?.url || "");
      const href = /^https?:\/\//i.test(url) ? escapeHtml(url) : "#";
      const title = escapeHtml(article?.title || "Untitled");
      const summary = escapeHtml(article?.summary || "");
      const publishedAt = formatDateTime(article?.published_at);
      const language = escapeHtml(article?.language || "");
      const topic = escapeHtml(article?.topic || "Other");
      const active = index === state.selectedSourceIndex;

      return `
        <article class="nl-source-card ${trace.anyHit ? "linked" : "missing"} ${active ? "active" : ""}">
          <div class="nl-source-header">
            <span class="nl-badge">#${index + 1}</span>
            <span class="nl-badge">${trace.citationId || "A?"}</span>
            <span class="nl-badge">${topic}</span>
            <span class="nl-badge">${language}</span>
          </div>
          <h4><a href="${href}" target="_blank" rel="noreferrer">${title}</a></h4>
          <p>${summary}</p>
          <div class="nl-source-flags">
            <span class="nl-flag ${trace.markdownHit ? "ok" : "warn"}">Markdown: ${trace.markdownHit ? "linked" : "missing"}</span>
            <span class="nl-flag ${trace.textHit ? "ok" : "warn"}">Text: ${trace.textHit ? "linked" : "missing"}</span>
          </div>
          <div class="nl-source-footer">
            <code>${escapeHtml(url)}</code>
            ${publishedAt ? `<span>${escapeHtml(publishedAt)}</span>` : ""}
          </div>
          <div class="nl-source-actions">
            <button type="button" data-focus-source="${index}">Compare in Draft</button>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderNewsletterEditor(doc) {
  const root = document.getElementById("newsletterEditor");
  if (!doc) {
    root.innerHTML = "<p>Select a document</p>";
    return;
  }

  const collections = doc.newsletter?.news_collections || [];
  if (!collections.length) {
    root.innerHTML = "<p>No collections</p>";
    return;
  }

  const collection = collections.find((item) => item.collection_id === state.selectedCollection) || collections[0];
  state.selectedCollection = collection.collection_id;

  const variants = collection.language_variants || [];
  const variant = variants.find((item) => (item.language || "").toLowerCase() === state.selectedLanguage) || variants[0] || {
    language: "en",
    headline: "",
    content_markdown: "",
    content_text: "",
    tone: "neutral",
    context_level: "standard",
  };

  state.selectedLanguage = variant.language || "en";
  if (!Array.isArray(collection.news) || !collection.news.length) {
    state.selectedSourceIndex = 0;
  } else if (state.selectedSourceIndex >= collection.news.length) {
    state.selectedSourceIndex = 0;
  }
  const variantPostStatus = String(
    variant.post_status ||
      (doc.status === "posted" ? "posted" : doc.status === "authorized" ? "authorized" : "draft"),
  ).toLowerCase();
  const refineTargetLanguage = state.selectedLanguage === "tr" ? "en" : "tr";
  const traceRows = (collection.news || []).map((article) => computeArticleTrace(article, variant));
  const linkedCount = traceRows.filter((item) => item.anyHit).length;
  const totalSources = traceRows.length;
  const variantValidation = variant.citation_validation || null;
  const initialMissing = Array.isArray(variantValidation?.missing_citations) ? variantValidation.missing_citations : [];
  const initialOrphan = Array.isArray(variantValidation?.orphan_citations) ? variantValidation.orphan_citations : [];

  root.innerHTML = `
    <div class="newsletter-shell">
      <div class="row nl-toolbar">
        <label>Collection
          <select id="nlCollection">${collections.map((item) => `<option value="${item.collection_id}" ${item.collection_id === collection.collection_id ? "selected" : ""}>${item.collection_id}</option>`).join("")}</select>
        </label>
        <label>Language
          <select id="nlLanguage">${["en", "tr"].map((item) => `<option value="${item}" ${item === state.selectedLanguage ? "selected" : ""}>${item}</option>`).join("")}</select>
        </label>
        <button id="nlAuthorize">Authorize</button>
        <button id="nlPostManual">Post Manually</button>
        <button id="nlDelete">Delete</button>
        <button id="nlPostX">Post to X</button>
      </div>

      <div class="nl-meta row">
        <span class="status-chip status-${escapeHtml(doc.status)}">${escapeHtml(doc.status)}</span>
        <span class="status-chip status-${escapeHtml(variantPostStatus)}">variant:${escapeHtml(variantPostStatus)}</span>
        <span class="nl-badge">Document: ${escapeHtml(doc.id)}</span>
        <span class="nl-badge">Post date: ${escapeHtml(doc.post_date)}</span>
        <span class="nl-badge">Updated: ${escapeHtml(formatDateTime(doc.updated_at))}</span>
      </div>
      <div id="nlActionResult" class="nl-trace-summary"></div>

      <div class="nl-layout">
        <section class="nl-main">
          <section class="nl-panel">
            <label class="nl-field">Headline
              <input id="nlHeadline" value="${escapeHtml(variant.headline || "")}" />
            </label>
            <div class="row">
              <label class="nl-field">Tone
                <input id="nlTone" value="${escapeHtml(variant.tone || "neutral")}" />
              </label>
              <label class="nl-field">Context
                <input id="nlContext" value="${escapeHtml(variant.context_level || "standard")}" />
              </label>
            </div>
            <label class="nl-field">Chatbot instruction
              <textarea id="nlInstruction" rows="2" placeholder="Refine style, tighten facts, keep citations..."></textarea>
            </label>
          </section>

          <section class="nl-panel">
            <div class="nl-editor-grid">
              <label class="nl-field">Markdown
                <textarea id="nlMarkdown" rows="16">${escapeHtml(variant.content_markdown || "")}</textarea>
              </label>
              <label class="nl-field">Text
                <textarea id="nlText" rows="16">${escapeHtml(variant.content_text || "")}</textarea>
              </label>
            </div>
            <div class="row">
              <label>Source language
                <select id="nlSourceLang">
                  ${["en", "tr"].map((item) => `<option value="${item}" ${item === state.selectedLanguage ? "selected" : ""}>${item}</option>`).join("")}
                </select>
              </label>
              <label>Target language
                <select id="nlTargetLang">
                  ${["en", "tr"].map((item) => `<option value="${item}" ${item === refineTargetLanguage ? "selected" : ""}>${item}</option>`).join("")}
                </select>
              </label>
              <button id="nlRefine">Refine with Chatbot</button>
              <button id="nlSave">Save Draft</button>
            </div>
          </section>

          <section class="nl-panel">
            <h3>Final Version Preview</h3>
            <div id="nlRenderedPreview" class="nl-rendered">${renderMarkdownLite(variant.content_markdown)}</div>
          </section>
        </section>

        <aside class="nl-side">
          <section class="nl-panel">
            <h3>Source Articles in Draft</h3>
            <p class="muted">Exact collection items and whether the final draft references them.</p>
            <div id="nlTraceSummary" class="nl-trace-summary">${linkedCount}/${totalSources} sources linked in final version</div>
            <div id="nlTraceDetails" class="nl-trace-summary">${initialMissing.length || initialOrphan.length ? `Missing: ${initialMissing.join(", ") || "none"} | Orphan: ${initialOrphan.join(", ") || "none"}` : "Citation validation: clean"}</div>
            <div id="nlArticleTrace" class="nl-article-list">
              ${renderArticleTraceCards(collection.news || [], variant)}
            </div>
          </section>

          <section class="nl-panel">
            <h3>Article to Final Comparator</h3>
            <p class="muted">Inspect one source article against markdown/text output with highlighted citation matches.</p>
            <div id="nlComparePanel"></div>
          </section>

          <section class="nl-panel">
            <h3>Revision Governance</h3>
            <p class="muted">Version history has moved to <strong>Version Studio</strong> for focused audit and traceability workflows.</p>
            <button id="nlOpenVersionStudio">Open Version Studio</button>
          </section>
        </aside>
      </div>
    </div>
  `;

  const refreshTraceAndPreview = () => {
    const liveVariant = {
      ...variant,
      content_markdown: document.getElementById("nlMarkdown").value,
      content_text: document.getElementById("nlText").value,
    };
    const liveTraceRows = (collection.news || []).map((article) => computeArticleTrace(article, liveVariant));
    const liveLinkedCount = liveTraceRows.filter((item) => item.anyHit).length;
    const missingCitations = (collection.news || [])
      .map((item, idx) => String(item?.citation_id || `A${idx + 1}`))
      .filter((citationId) => !liveTraceRows.some((trace) => trace.citationId === citationId && trace.anyHit));
    const referencedSet = new Set([
      ...extractCitationIds(liveVariant.content_markdown),
      ...extractCitationIds(liveVariant.content_text),
    ]);
    const requiredSet = new Set((collection.news || []).map((item, idx) => String(item?.citation_id || `A${idx + 1}`).toUpperCase()));
    const orphanCitations = [...referencedSet].filter((item) => !requiredSet.has(item));

    document.getElementById("nlTraceSummary").textContent =
      `${liveLinkedCount}/${liveTraceRows.length} sources linked in final version`;
    document.getElementById("nlTraceDetails").textContent =
      missingCitations.length || orphanCitations.length
        ? `Missing: ${missingCitations.join(", ") || "none"} | Orphan: ${orphanCitations.join(", ") || "none"}`
        : "Citation validation: clean";
    document.getElementById("nlArticleTrace").innerHTML = renderArticleTraceCards(collection.news || [], liveVariant);
    document.querySelectorAll("button[data-focus-source]").forEach((button) => {
      button.addEventListener("click", () => {
        const sourceIndex = Number(button.getAttribute("data-focus-source"));
        if (Number.isNaN(sourceIndex)) return;
        state.selectedSourceIndex = sourceIndex;
        refreshTraceAndPreview();
      });
    });
    document.getElementById("nlRenderedPreview").innerHTML = renderMarkdownLite(liveVariant.content_markdown);

    const compareRoot = document.getElementById("nlComparePanel");
    if (!compareRoot) return;

    const sourceItems = collection.news || [];
    if (!sourceItems.length) {
      compareRoot.innerHTML = "<p class=\"muted\">No source article available.</p>";
      return;
    }

    const selectedIndex = Math.max(0, Math.min(state.selectedSourceIndex, sourceItems.length - 1));
    state.selectedSourceIndex = selectedIndex;
    const selectedArticle = sourceItems[selectedIndex];
    const selectedTrace = computeArticleTrace(selectedArticle, liveVariant);
    const citationProbe = selectedTrace.citationId || selectedArticle?.citation_id || "";
    const urlProbe = selectedArticle?.url || "";
    const titleProbe = selectedArticle?.title || "";
    const probes = [citationProbe, urlProbe, titleProbe].filter(Boolean);
    const markdownSnippet = extractContextSnippet(liveVariant.content_markdown, probes, 210);
    const textSnippet = extractContextSnippet(liveVariant.content_text, probes, 210);
    const sourceSummary = selectedArticle?.summary || selectedArticle?.full_text || "";
    const sourceSnippet = extractContextSnippet(sourceSummary, probes, 170);

    compareRoot.innerHTML = `
      <div class="nl-compare-grid">
        <article class="nl-compare-panel">
          <h4>Source Article</h4>
          <div class="nl-kv">
            <span>Citation</span><span><code>${escapeHtml(String(citationProbe || "A?"))}</code></span>
            <span>Title</span><span>${escapeHtml(selectedArticle?.title || "Untitled")}</span>
            <span>URL</span><span><a href="${escapeHtml(urlProbe || "#")}" target="_blank" rel="noreferrer">${escapeHtml(urlProbe || "-")}</a></span>
            <span>Topic</span><span>${escapeHtml(selectedArticle?.topic || "Other")}</span>
          </div>
          <p>${emphasizeProbes(sourceSnippet || "No summary text available.", probes)}</p>
        </article>
        <article class="nl-compare-panel">
          <h4>Final Markdown Match</h4>
          <p>${emphasizeProbes(markdownSnippet || "No markdown match.", probes)}</p>
          <h4>Final Text Match</h4>
          <p>${emphasizeProbes(textSnippet || "No plain-text match.", probes)}</p>
          <div class="nl-source-flags">
            <span class="nl-flag ${selectedTrace.markdownHit ? "ok" : "warn"}">Markdown ${selectedTrace.markdownHit ? "linked" : "missing"}</span>
            <span class="nl-flag ${selectedTrace.textHit ? "ok" : "warn"}">Text ${selectedTrace.textHit ? "linked" : "missing"}</span>
          </div>
        </article>
      </div>
    `;
  };

  const setActionResult = (message, isError = false) => {
    const node = document.getElementById("nlActionResult");
    node.textContent = message || "";
    node.style.color = isError ? "#9f3f4a" : "#0b5f4a";
  };

  document.getElementById("nlCollection").addEventListener("change", (event) => {
    state.selectedCollection = event.target.value;
    state.selectedVersionId = null;
    state.selectedSourceIndex = 0;
    renderNewsletterEditor(doc);
    refreshVersionStudio();
  });

  document.getElementById("nlLanguage").addEventListener("change", (event) => {
    state.selectedLanguage = event.target.value;
    state.selectedVersionId = null;
    state.selectedSourceIndex = 0;
    renderNewsletterEditor(doc);
    refreshVersionStudio();
  });

  document.getElementById("nlMarkdown").addEventListener("input", refreshTraceAndPreview);
  document.getElementById("nlText").addEventListener("input", refreshTraceAndPreview);

  document.getElementById("nlSave").addEventListener("click", async () => {
    try {
      await fetchJson(`/newsletter/documents/${doc.id}/save-draft`, {
        method: "POST",
        body: JSON.stringify({
          collectionId: state.selectedCollection,
          language: state.selectedLanguage,
          headline: document.getElementById("nlHeadline").value,
          contentMarkdown: document.getElementById("nlMarkdown").value,
          contentText: document.getElementById("nlText").value,
          tone: document.getElementById("nlTone").value,
          contextLevel: document.getElementById("nlContext").value,
        }),
      });
      setActionResult("Draft saved.");
      await refreshNewsletter();
    } catch (error) {
      setActionResult(String(error), true);
    }
  });

  document.getElementById("nlRefine").addEventListener("click", async () => {
    const sourceLanguage = document.getElementById("nlSourceLang").value;
    const targetLanguage = document.getElementById("nlTargetLang").value;
    const tone = document.getElementById("nlTone").value;
    const contextLevel = document.getElementById("nlContext").value;
    const userInstruction = document.getElementById("nlInstruction").value;

    try {
      await fetchJson(`/newsletter/documents/${doc.id}/refine`, {
        method: "POST",
        body: JSON.stringify({
          collectionId: state.selectedCollection,
          sourceLanguage,
          targetLanguage,
          tone,
          contextLevel,
          userInstruction,
        }),
      });

      state.selectedLanguage = targetLanguage;
      setActionResult(`Refined ${sourceLanguage} -> ${targetLanguage}.`);
      await refreshNewsletter();
    } catch (error) {
      setActionResult(String(error), true);
    }
  });

  document.getElementById("nlAuthorize").addEventListener("click", async () => {
    try {
      await fetchJson(`/newsletter/documents/${doc.id}/authorize`, {
        method: "POST",
        body: JSON.stringify({
          collectionId: state.selectedCollection,
          language: state.selectedLanguage,
        }),
      });
      setActionResult(`Variant authorized: ${state.selectedCollection}/${state.selectedLanguage}`);
      await refreshNewsletter();
    } catch (error) {
      setActionResult(String(error), true);
    }
  });

  document.getElementById("nlPostManual").addEventListener("click", async () => {
    try {
      await fetchJson(`/newsletter/documents/${doc.id}/manual-posted`, { method: "POST", body: JSON.stringify({}) });
      setActionResult("Marked as manually posted.");
      await refreshNewsletter();
    } catch (error) {
      setActionResult(String(error), true);
    }
  });

  document.getElementById("nlDelete").addEventListener("click", async () => {
    try {
      await fetchJson(`/newsletter/documents/${doc.id}/delete`, { method: "POST", body: JSON.stringify({}) });
      setActionResult("Document deleted.");
      await refreshNewsletter();
    } catch (error) {
      setActionResult(String(error), true);
    }
  });

  document.getElementById("nlPostX").addEventListener("click", async () => {
    try {
      await fetchJson(`/newsletter/documents/${doc.id}/post-to-x`, {
        method: "POST",
        body: JSON.stringify({ collectionId: state.selectedCollection, language: state.selectedLanguage }),
      });
      setActionResult("Posted to X.");
      await refreshNewsletter();
    } catch (error) {
      setActionResult(String(error), true);
    }
  });

  document.getElementById("nlOpenVersionStudio").addEventListener("click", async () => {
    activateTab("versions");
    await refreshVersionStudio();
  });

  refreshVersionStudio();
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function refreshVersionStudio() {
  const root = document.getElementById("versionHistoryTable");
  const detailRoot = document.getElementById("versionInspector");
  const docSelect = document.getElementById("versionDocSelect");
  const collectionSelect = document.getElementById("versionCollectionSelect");
  const languageSelect = document.getElementById("versionLanguageSelect");
  if (!root || !detailRoot || !docSelect || !collectionSelect || !languageSelect) return;

  const docs = state.newsletterDocs || [];
  if (!docs.length) {
    docSelect.innerHTML = "";
    collectionSelect.innerHTML = "";
    root.innerHTML = "<p class=\"muted\">No newsletter documents.</p>";
    detailRoot.innerHTML = "<p class=\"muted\">Select a document to inspect versions.</p>";
    return;
  }

  if (!docs.some((item) => item.id === state.selectedNewsletterDocId)) {
    state.selectedNewsletterDocId = docs[0].id;
  }

  docSelect.innerHTML = docs
    .map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === state.selectedNewsletterDocId ? "selected" : ""}>${escapeHtml(item.post_date)} · ${escapeHtml(item.status)} · ${escapeHtml(item.id.slice(0, 8))}</option>`)
    .join("");

  const selectedDocId = docSelect.value || state.selectedNewsletterDocId;
  if (!selectedDocId) {
    root.innerHTML = "<p class=\"muted\">No document selected.</p>";
    return;
  }

  let doc = state.selectedNewsletterDoc;
  if (!doc || doc.id !== selectedDocId) {
    doc = await fetchJson(`/newsletter/documents/${encodeURIComponent(selectedDocId)}`);
    state.selectedNewsletterDoc = doc;
    state.selectedNewsletterDocId = doc.id;
  }

  const collections = doc.newsletter?.news_collections || [];
  if (!collections.length) {
    collectionSelect.innerHTML = "";
    root.innerHTML = "<p class=\"muted\">Selected document has no collections.</p>";
    detailRoot.innerHTML = "<p class=\"muted\">No versions available.</p>";
    return;
  }

  if (!collections.some((item) => item.collection_id === state.selectedCollection)) {
    state.selectedCollection = collections[0].collection_id;
  }
  collectionSelect.innerHTML = collections
    .map((item) => `<option value="${escapeHtml(item.collection_id)}" ${item.collection_id === state.selectedCollection ? "selected" : ""}>${escapeHtml(item.collection_id)}</option>`)
    .join("");

  const selectedCollection = collectionSelect.value || state.selectedCollection;
  state.selectedCollection = selectedCollection;

  const selectedCollectionPayload = collections.find((item) => item.collection_id === selectedCollection) || collections[0];
  const supportedLanguages = ["en", "tr"];
  const availableLanguages = new Set(
    [...(selectedCollectionPayload.language_variants || []).map((item) => String(item.language || "").toLowerCase()), ...supportedLanguages].filter(Boolean),
  );
  if (!availableLanguages.has(state.selectedLanguage)) {
    state.selectedLanguage = supportedLanguages.find((lang) => availableLanguages.has(lang)) || [...availableLanguages][0] || "en";
  }
  languageSelect.innerHTML = [...availableLanguages]
    .sort()
    .map((lang) => `<option value="${escapeHtml(lang)}" ${lang === state.selectedLanguage ? "selected" : ""}>${escapeHtml(lang)}</option>`)
    .join("");

  const selectedLanguage = languageSelect.value || state.selectedLanguage;
  state.selectedLanguage = selectedLanguage;

  const versionsTableKey = "versions";
  const versionsTable = getTableState(versionsTableKey);
  const versionsQuery = new URLSearchParams({
    collectionId: String(state.selectedCollection),
    language: String(state.selectedLanguage),
    limit: String(versionsTable.limit),
    offset: String(versionsTable.offset),
    sortDir: String(versionsTable.sortDir || "desc"),
  });
  const versions = await fetchJson(
    `/newsletter/documents/${state.selectedNewsletterDoc.id}/versions?${versionsQuery.toString()}`,
  );

  if (!versions.items?.length) {
    root.innerHTML = "<p class=\"muted\">No versions for selected collection/language.</p>";
    detailRoot.innerHTML = "<p class=\"muted\">No version details available.</p>";
    return;
  }

  const items = versions.items;
  if (!items.some((item) => item.version_id === state.selectedVersionId)) {
    state.selectedVersionId = items[0].version_id;
  }

  root.innerHTML = `
    ${renderPager(versionsTableKey, versions, { label: "Versions" })}
    <div class="table"><table>
      <tr><th>versionId</th><th data-sort="at" class="th-sort">at${sortArrow(versionsTableKey, "at")}</th><th>action</th><th>tone</th><th>context</th><th></th></tr>
      ${items
        .map(
          (item) => `<tr class="${item.version_id === state.selectedVersionId ? "selected-version-row" : ""}">
        <td><button class="nl-link-btn" data-open-version="${escapeHtml(item.version_id)}">${escapeHtml(item.version_id)}</button></td><td>${escapeHtml(formatDateTime(item.at))}</td><td>${escapeHtml(item.action || "")}</td><td>${escapeHtml(item.tone || "")}</td><td>${escapeHtml(item.context_level || "")}</td>
        <td><button data-rollback="${item.version_id}">Rollback</button></td>
      </tr>`,
        )
        .join("")}
    </table></div>
  `;

  root.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", async () => {
      const column = th.getAttribute("data-sort");
      if (!column) return;
      setTableSort(versionsTableKey, column, "desc");
      await refreshVersionStudio();
    });
  });

  root.querySelectorAll("button[data-page-prev]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(versionsTableKey);
      setTableOffset(versionsTableKey, tableState.offset - tableState.limit);
      await refreshVersionStudio();
    });
  });
  root.querySelectorAll("button[data-page-next]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tableState = getTableState(versionsTableKey);
      setTableOffset(versionsTableKey, tableState.offset + tableState.limit);
      await refreshVersionStudio();
    });
  });

  const renderVersionDetails = async (version) => {
    if (!version) {
      detailRoot.innerHTML = "<p class=\"muted\">Select a versionId to inspect details.</p>";
      return;
    }

    detailRoot.innerHTML = "<p class=\"muted\">Loading version details...</p>";
    const payload = extractVersionPayload(version);
    const transactions = deriveTransactionEvents(doc, version);

    let integrationLogs = [];
    let integrationError = "";
    try {
      const logs = await getPipelineLogsForRun(doc?.pipeline_run_id);
      integrationLogs = deriveIntegrationLogs(logs, version);
    } catch (error) {
      integrationError = String(error);
    }

    detailRoot.innerHTML = `
      <div class="nl-version-inspector">
        <h4>Version Inspector</h4>
        <div class="nl-version-grid">
          <div class="nl-panel-soft">
            <h5>Metadata & Result</h5>
            <div class="nl-kv">
              <span>versionId</span><code>${escapeHtml(version.version_id || "")}</code>
              <span>at</span><span>${escapeHtml(formatDateTime(version.at))}</span>
              <span>action</span><span>${escapeHtml(version.action || "")}</span>
              <span>actor</span><span>${escapeHtml(version.actor || "")}</span>
              <span>language</span><span>${escapeHtml(version.language || "")}</span>
              <span>collection</span><span>${escapeHtml(version.collection_id || "")}</span>
              <span>tone</span><span>${escapeHtml(version.tone || "")}</span>
              <span>context</span><span>${escapeHtml(version.context_level || "")}</span>
              <span>note</span><span>${escapeHtml(version.note || "-")}</span>
            </div>
          </div>
          <div class="nl-panel-soft">
            <h5>Payload</h5>
            ${renderJsonPre(payload)}
          </div>
        </div>

        <div class="nl-version-grid">
          <div class="nl-panel-soft">
            <h5>Result (Markdown Preview)</h5>
            <div class="nl-rendered">${renderMarkdownLite(payload.content_markdown || "")}</div>
          </div>
          <div class="nl-panel-soft">
            <h5>Result (Plain Text)</h5>
            <pre>${escapeHtml(payload.content_text || "")}</pre>
          </div>
        </div>

        <div class="nl-version-grid">
          <div class="nl-panel-soft">
            <h5>Event Transactions</h5>
            <div class="table"><table>
              <tr><th>at</th><th>action</th><th>actor</th><th>note</th></tr>
              ${
                transactions.length
                  ? transactions
                    .map((event) => `<tr><td>${escapeHtml(formatDateTime(event.at))}</td><td>${escapeHtml(event.action || "")}</td><td>${escapeHtml(event.actor || "")}</td><td>${escapeHtml(event.note || "")}</td></tr>`)
                    .join("")
                  : "<tr><td colspan=\"4\" class=\"muted\">No transaction events found.</td></tr>"
              }
            </table></div>
          </div>
          <div class="nl-panel-soft">
            <h5>Integration Logs ${doc?.pipeline_run_id ? `(run ${escapeHtml(doc.pipeline_run_id)})` : ""}</h5>
            ${
              integrationError
                ? `<p class="muted">${escapeHtml(integrationError)}</p>`
                : `<div class="table"><table>
                <tr><th>ts</th><th>level</th><th>step</th><th>message</th><th>durationMs</th><th>payload</th></tr>
                ${
                  integrationLogs.length
                    ? integrationLogs
                      .map((log) => `<tr>
                      <td>${escapeHtml(formatDateTime(log.ts))}</td>
                      <td>${escapeHtml(log.level || "")}</td>
                      <td>${escapeHtml(log.step || "")}</td>
                      <td>${escapeHtml(log.message || "")}</td>
                      <td>${escapeHtml(log.durationMs ?? "")}</td>
                      <td>${renderJsonPre(log.payloadJson || null)}</td>
                    </tr>`)
                      .join("")
                    : "<tr><td colspan=\"6\" class=\"muted\">No integration logs found for this transaction.</td></tr>"
                }
              </table></div>`
            }
          </div>
        </div>
      </div>
    `;
  };

  const selectedVersion = items.find((item) => item.version_id === state.selectedVersionId) || items[0];
  state.selectedVersionId = selectedVersion?.version_id || null;

  root.querySelectorAll("button[data-open-version]").forEach((button) => {
    button.addEventListener("click", async () => {
      const versionId = button.getAttribute("data-open-version");
      if (!versionId) return;
      state.selectedVersionId = versionId;
      await refreshVersionStudio();
    });
  });

  root.querySelectorAll("button[data-rollback]").forEach((button) => {
    button.addEventListener("click", async () => {
      const versionId = button.getAttribute("data-rollback");
      await fetchJson(`/newsletter/documents/${state.selectedNewsletterDoc.id}/rollback`, {
        method: "POST",
        body: JSON.stringify({ versionId }),
      });
      await refreshNewsletter();
      await refreshVersionStudio();
    });
  });

  await renderVersionDetails(selectedVersion);
}

function bindVersionStudioActions() {
  const refreshBtn = document.getElementById("versionRefreshBtn");
  const docSelect = document.getElementById("versionDocSelect");
  const collectionSelect = document.getElementById("versionCollectionSelect");
  const languageSelect = document.getElementById("versionLanguageSelect");
  const layoutSwitch = document.getElementById("versionLayoutSwitch");

  applyVersionStudioLayout(loadVersionStudioLayout());

  refreshBtn?.addEventListener("click", async () => {
    await refreshVersionStudio();
  });

  docSelect?.addEventListener("change", async (event) => {
    state.selectedNewsletterDocId = event.target.value;
    state.selectedCollection = null;
    state.selectedVersionId = null;
    await refreshVersionStudio();
  });

  collectionSelect?.addEventListener("change", async (event) => {
    state.selectedCollection = event.target.value;
    state.selectedVersionId = null;
    await refreshVersionStudio();
  });

  languageSelect?.addEventListener("change", async (event) => {
    state.selectedLanguage = event.target.value;
    state.selectedVersionId = null;
    await refreshVersionStudio();
  });

  layoutSwitch?.addEventListener("click", () => {
    const next = state.versionStudioLayout === "stacked" ? "split" : "stacked";
    applyVersionStudioLayout(next);
  });
}

async function refreshNewsletter() {
  const status = document.getElementById("newsletterStatus").value;
  const tableKey = "newsletterDocs";
  const table = getTableState(tableKey);
  const query = new URLSearchParams({
    limit: String(table.limit),
    offset: String(table.offset),
    sortBy: String(table.sortBy || "updated_at"),
    sortDir: String(table.sortDir || "desc"),
  });
  if (status) query.set("status", status);
  const docs = await fetchJson(`/newsletter/documents/page?${query.toString()}`);
  const previousDocId = state.selectedNewsletterDoc?.id || null;

  const rows = docs.items || [];
  state.newsletterDocs = rows;
  if (rows.length && !rows.some((item) => item.id === state.selectedNewsletterDocId)) {
    state.selectedNewsletterDocId = rows[0].id;
  }
  renderNewsletterDocs(rows, docs);

  if (!rows.length) {
    state.selectedNewsletterDoc = null;
    state.selectedNewsletterDocId = null;
    state.selectedVersionId = null;
    renderNewsletterEditor(null);
    await refreshVersionStudio();
    return;
  }

  const selectedId = state.selectedNewsletterDocId || rows[0].id;
  state.selectedNewsletterDocId = selectedId;
  if (previousDocId && previousDocId !== selectedId) {
    state.selectedVersionId = null;
  }
  const doc = await fetchJson(`/newsletter/documents/${selectedId}`);
  state.selectedNewsletterDoc = doc;
  renderNewsletterEditor(doc);
  await refreshVersionStudio();
}

async function updateHealth() {
  const badge = document.getElementById("healthBadge");
  try {
    const health = await fetchJson("/health");
    badge.textContent = `backend: ${health.status}`;
  } catch {
    badge.textContent = "backend: down";
  }
}

function setPipelinePanelVisible(visible) {
  const panel = document.getElementById("pipelineRunPanel");
  if (!panel) return;
  panel.classList.toggle("hidden", !visible);
}

function resetPipelinePanel() {
  const label = document.getElementById("pipelineProgressLabel");
  const meta = document.getElementById("pipelineProgressMeta");
  const progress = document.getElementById("pipelineProgress");
  const logStream = document.getElementById("pipelineLogStream");
  if (label) label.textContent = "Pipeline starting...";
  if (meta) meta.textContent = "";
  if (progress) progress.value = 1;
  if (logStream) logStream.value = "";
}

function appendPipelineLog(lines) {
  const logStream = document.getElementById("pipelineLogStream");
  if (!logStream) return;
  const payload = Array.isArray(lines) ? lines.join("\n") : String(lines || "");
  if (!payload) return;
  const next = `${logStream.value}${logStream.value ? "\n" : ""}${payload}`;
  logStream.value = next.length > 120_000 ? next.slice(next.length - 120_000) : next;
  logStream.scrollTop = logStream.scrollHeight;
}

function formatRunLogRow(row) {
  const ts = formatDateTime(row.ts);
  const level = String(row.level || "").toUpperCase().padEnd(7, " ");
  const step = String(row.step || "").padEnd(14, " ");
  const msg = String(row.message || "");
  return `${ts}  ${level}  ${step}  ${msg}`;
}

function computeProgressFromLogs(logs) {
  const steps = ["ingestion", "normalization", "enrichment", "dedup", "post_generation"];
  const completed = new Set();
  for (const row of logs) {
    const step = String(row.step || "").toLowerCase();
    const message = String(row.message || "").toLowerCase();
    if (steps.includes(step) && message.includes("completed")) {
      completed.add(step);
    }
  }
  const ratio = completed.size / steps.length;
  return {
    completedCount: completed.size,
    totalSteps: steps.length,
    percent: Math.max(2, Math.min(95, Math.round(ratio * 100))),
  };
}

function showPipelineModal(contentHtml, subtitle, actions) {
  const modal = document.getElementById("pipelineSummaryModal");
  const body = document.getElementById("pipelineSummaryBody");
  const subtitleEl = document.getElementById("pipelineSummarySubtitle");
  const approveBtn = document.getElementById("pipelineApproveConvertBtn");
  const openBtn = document.getElementById("pipelineOpenNewsletterBtn");
  if (!modal || !body) return;

  body.innerHTML = contentHtml;
  if (subtitleEl) subtitleEl.textContent = subtitle || "";

  if (approveBtn) {
    approveBtn.style.display = actions?.canApproveConvert ? "" : "none";
    // Always reset state between runs so stale disabled flags don't break UX.
    approveBtn.disabled = false;
    approveBtn.textContent = "Approve & Convert to TR";
  }
  if (openBtn) {
    openBtn.style.display = actions?.canOpenNewsletter ? "" : "none";
    openBtn.disabled = false;
  }

  modal.classList.remove("hidden");
}

function hidePipelineModal() {
  const modal = document.getElementById("pipelineSummaryModal");
  modal?.classList.add("hidden");
  const approveBtn = document.getElementById("pipelineApproveConvertBtn");
  if (approveBtn) {
    approveBtn.disabled = false;
    approveBtn.textContent = "Approve & Convert to TR";
  }
  const openBtn = document.getElementById("pipelineOpenNewsletterBtn");
  if (openBtn) openBtn.disabled = false;
}

async function fetchRunDetails(runId) {
  return fetchJson(`/pipeline/runs/${encodeURIComponent(runId)}`);
}

async function fetchRunOutput(runId) {
  return fetchJson(`/pipeline/runs/${encodeURIComponent(runId)}/output`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function followPipelineRun(runId) {
  const progress = document.getElementById("pipelineProgress");
  const label = document.getElementById("pipelineProgressLabel");
  const meta = document.getElementById("pipelineProgressMeta");

  const runState = { runId, logOffset: 0, logsSeen: [] };
  state.activePipelineRun = runState;

  const basePollIntervalMs = 900;
  let pollIntervalMs = basePollIntervalMs;
  let lastStatus = "running";
  let consecutiveFailures = 0;
  let lastFailureSignature = null;
  let lastFailureLoggedAt = 0;
  let wasOffline = false;

  while (true) {
    if (!state.activePipelineRun || state.activePipelineRun.runId !== runId) {
      return;
    }

    try {
      const page = await fetchJson(`/pipeline/runs/${encodeURIComponent(runId)}/logs/page?limit=200&offset=${runState.logOffset}`);
      const rows = page.items || [];
      if (rows.length) {
        runState.logOffset += rows.length;
        runState.logsSeen.push(...rows);
        appendPipelineLog(rows.map(formatRunLogRow));
      }

      const derived = computeProgressFromLogs(runState.logsSeen);
      if (progress) progress.value = derived.percent;
      if (label) label.textContent = `Pipeline running (${derived.completedCount}/${derived.totalSteps} stages)`;

      const details = await fetchRunDetails(runId);
      lastStatus = String(details.status || "running");
      const counts = `ingested=${details.itemsIngested} normalized=${details.itemsNormalized} dupes=${details.duplicatesCount} selected=${details.selectedCount} errors=${details.errorsCount}`;
      if (meta) meta.textContent = `${counts} · status=${lastStatus}`;

      if (wasOffline) {
        appendPipelineLog("INFO: Reconnected to backend.");
        wasOffline = false;
      }
      consecutiveFailures = 0;
      pollIntervalMs = basePollIntervalMs;

      if (lastStatus !== "running") {
        if (progress) progress.value = 100;
        if (label) label.textContent = lastStatus === "success" ? "Pipeline completed" : "Pipeline failed";
        await refreshOverview();

        let output = null;
        try {
          output = await fetchRunOutput(runId);
        } catch (error) {
          output = { error: String(error) };
        }

        const summary = output?.run || details;
        const post = output?.post || null;
        const selectedArticles = output?.selectedArticles || [];
        const newsletter = output?.newsletter || null;

        const summaryCard = `
          <div class="nl-panel-soft">
            <h5>Outcome</h5>
            <div class="nl-kv">
              <span>runId</span><code>${escapeHtml(runId)}</code>
              <span>status</span><span>${escapeHtml(String(summary.status || lastStatus))}</span>
              <span>duration</span><span>${escapeHtml(summary.durationMs ?? "-")}</span>
              <span>ingested</span><span>${escapeHtml(summary.itemsIngested ?? 0)}</span>
              <span>normalized</span><span>${escapeHtml(summary.itemsNormalized ?? 0)}</span>
              <span>duplicates</span><span>${escapeHtml(summary.duplicatesCount ?? 0)}</span>
              <span>selected</span><span>${escapeHtml(summary.selectedCount ?? 0)}</span>
              <span>errors</span><span>${escapeHtml(summary.errorsCount ?? 0)}</span>
              <span>post</span><span>${post ? escapeHtml(String(post.postDate || "")) : "-"}</span>
            </div>
          </div>
        `;

        const newsList = selectedArticles.length
          ? `<div class="pipeline-summary-list">
              ${selectedArticles.map((item) => `
                <div class="pipeline-summary-item">
                  <h4><a href="${escapeHtml(item.url || "#")}" target="_blank" rel="noreferrer">${escapeHtml(item.title || "Untitled")}</a></h4>
                  <p>${escapeHtml(item.summary || "")}</p>
                  <div class="nl-source-flags">
                    <span class="nl-flag ok">${escapeHtml(String(item.topic || ""))}</span>
                    <span class="nl-flag">${escapeHtml(String(item.language || "en"))}</span>
                  </div>
                </div>
              `).join("")}
            </div>`
          : `<p class="muted">No new selected news items in this run.</p>`;

        const postPreview = post
          ? `<div class="nl-panel-soft">
              <h5>Draft Post (English)</h5>
              <div class="nl-rendered">${renderMarkdownLite(post.contentMarkdown || "")}</div>
            </div>`
          : `<div class="nl-panel-soft"><h5>Draft Post</h5><p class="muted">No post generated.</p></div>`;

        const html = `
          <div class="pipeline-summary-grid">
            ${summaryCard}
            <div class="nl-panel-soft">
              <h5>Selected News (English)</h5>
              ${newsList}
            </div>
          </div>
          <div class="nl-version-detail">
            ${postPreview}
          </div>
        `;

        showPipelineModal(
          html,
          post ? `Post date: ${post.postDate || ""}` : "",
          {
            canApproveConvert: Boolean(newsletter?.documentId && newsletter?.collectionId),
            canOpenNewsletter: Boolean(newsletter?.documentId),
          },
        );

        const approveBtn = document.getElementById("pipelineApproveConvertBtn");
        const openBtn = document.getElementById("pipelineOpenNewsletterBtn");
        if (approveBtn) {
          approveBtn.onclick = async () => {
            if (!newsletter?.documentId || !newsletter?.collectionId) return;
            approveBtn.disabled = true;
            approveBtn.textContent = "Converting…";
            appendPipelineLog("Approve & convert to Turkish: started");
            try {
              const result = await fetchJson(`/newsletter/documents/${encodeURIComponent(newsletter.documentId)}/approve-convert-tr`, {
                method: "POST",
                body: JSON.stringify({
                  collectionId: newsletter.collectionId,
                  sourceLanguage: "en",
                  tone: "playful",
                  contextLevel: "turkish,daily,automotive,ev",
                  userInstruction: "",
                }),
              });

              const turkishNews = result?.turkishNews || {};
              appendPipelineLog(
                `Approve & convert to Turkish: completed (processed=${turkishNews.processed ?? "?"} upserted=${turkishNews.upserted ?? "?"} errors=${(turkishNews.errors || []).length})`,
              );

              // Refresh Turkish views so the user sees immediate results.
              await refreshTurkishNews();
              await refreshNewsletterTr();

              // Default to opening the TR newsletter editor after conversion (as requested workflow).
              state.selectedNewsletterDocId = newsletter.documentId;
              state.selectedLanguage = "tr";
              activateTab("newsletter");
              await refreshNewsletter();
            } catch (error) {
              appendPipelineLog(`ERROR: ${String(error)}`);
            } finally {
              approveBtn.disabled = false;
              approveBtn.textContent = "Approve & Convert to TR";
            }
          };
        }
        if (openBtn) {
          openBtn.onclick = async () => {
            if (!newsletter?.documentId) return;
            state.selectedNewsletterDocId = newsletter.documentId;
            activateTab("newsletter");
            await refreshNewsletter();
            hidePipelineModal();
          };
        }

        break;
      }
    } catch (error) {
      consecutiveFailures += 1;
      wasOffline = true;

      const signature = String(error && error.name ? `${error.name}:${error.message || ""}` : error);
      const now = Date.now();
      const shouldLog = consecutiveFailures === 1 || signature !== lastFailureSignature || now - lastFailureLoggedAt > 12_000;

      if (shouldLog) {
        lastFailureSignature = signature;
        lastFailureLoggedAt = now;
        const waitSeconds = Math.max(1, Math.round(pollIntervalMs / 1000));
        appendPipelineLog(`WARN: backend unreachable (${String(error)}) · retrying in ~${waitSeconds}s`);
      }

      if (label) label.textContent = "Pipeline running (waiting for backend...)";
      if (meta) meta.textContent = "backend unreachable";

      pollIntervalMs = Math.min(10_000, Math.round(pollIntervalMs * 1.6));
    }

    await sleep(pollIntervalMs);
  }
}

async function startPipelineRun() {
  const runBtn = document.getElementById("runPipelineBtn");
  if (runBtn) runBtn.disabled = true;
  setPipelinePanelVisible(true);
  resetPipelinePanel();

  try {
    const outcome = await fetchJson("/pipeline/run/async", {
      method: "POST",
      body: JSON.stringify({ forcePost: false }),
    });
    const runId = outcome.runId;
    appendPipelineLog(`Started pipeline run: ${runId}`);
    await followPipelineRun(runId);
  } catch (error) {
    appendPipelineLog(`ERROR: ${String(error)}`);
  } finally {
    if (runBtn) runBtn.disabled = false;
  }
}

document.getElementById("runPipelineBtn").addEventListener("click", startPipelineRun);

document.getElementById("pipelineHideBtn")?.addEventListener("click", () => {
  setPipelinePanelVisible(false);
});

document.getElementById("newsDetailModalClose")?.addEventListener("click", hideNewsDetailModal);
document.querySelectorAll("[data-close-news-detail-modal=\"true\"]").forEach((el) => {
  el.addEventListener("click", hideNewsDetailModal);
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const modal = document.getElementById("newsDetailModal");
  if (modal && !modal.classList.contains("hidden")) {
    hideNewsDetailModal();
  }
});
document.getElementById("pipelineModalClose")?.addEventListener("click", hidePipelineModal);
document.querySelectorAll("[data-close-modal=\"true\"]").forEach((el) => {
  el.addEventListener("click", hidePipelineModal);
});
document.getElementById("cpoResultModalClose")?.addEventListener("click", hideCpoResultModal);
document.querySelectorAll("[data-close-cpo-result-modal=\"true\"]").forEach((el) => {
  el.addEventListener("click", hideCpoResultModal);
});
document.getElementById("cpoSourceEditorModalClose")?.addEventListener("click", hideCpoSourceEditorModal);
document.querySelectorAll("[data-close-cpo-source-editor-modal=\"true\"]").forEach((el) => {
  el.addEventListener("click", hideCpoSourceEditorModal);
});

document.getElementById("refreshNewsletter").addEventListener("click", refreshNewsletter);
document.getElementById("newsletterStatus").addEventListener("change", refreshNewsletter);
document.getElementById("refreshNewsletterTr")?.addEventListener("click", refreshNewsletterTr);
document.getElementById("newsletterTrStatus")?.addEventListener("change", refreshNewsletterTr);
document.getElementById("trNewsRefreshBtn")?.addEventListener("click", () => refreshTurkishNews());
document.getElementById("trNewsSearchInput")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    refreshTurkishNews();
  }
});
document.getElementById("logsRefreshBtn").addEventListener("click", refreshLogs);

async function bootstrap() {
  bindNewsActions();
  bindLocalLlmActions();
  bindLlmEditorActions();
  bindSourceActions();
  bindCpoSourceActions();
  bindCpoPipelineActions();
  bindCpoResultActions();
  bindXUserActions();
  bindAdminActions();
  bindVersionStudioActions();
  try {
    await ensureTaxonomyPacksLoaded();
    renderNewsTrendPackOptions();
  } catch {
    state.taxonomyGroups = [];
    state.taxonomyPacks = [];
  }
  await updateHealth();
  const bootstrapTasks = [
    ["overview", refreshOverview()],
    ["sources", refreshSources()],
    ["cpo-sources", refreshCpoSources()],
    ["cpo-pipeline", refreshCpoPipelinePlan()],
    ["cpo-scheduler-jobs", refreshCpoSchedulerJobs()],
    ["cpo-results", refreshCpoResults()],
    ["xusers", refreshXUsers()],
    ["news", refreshNews()],
    ["news-tr", refreshTurkishNews()],
    ["local-llm", refreshLocalLlm()],
    ["llm-editor", refreshLlmEditor()],
    ["observability", refreshObservability()],
    ["config", refreshConfig()],
    ["logs", refreshLogs()],
    ["newsletter", refreshNewsletter()],
    ["newsletter-tr", refreshNewsletterTr()],
    ["versions", refreshVersionStudio()],
  ];
  const settled = await Promise.allSettled(bootstrapTasks.map((item) => item[1]));
  const failures = settled
    .map((result, index) => ({ result, label: bootstrapTasks[index][0] }))
    .filter((item) => item.result.status === "rejected");
  if (failures.length) {
    // eslint-disable-next-line no-console
    console.error(
      "dashboard_bootstrap_partial_failure",
      failures.map((item) => ({
        area: item.label,
        error: String(item.result.reason || "unknown_error"),
      })),
    );
  }
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
});
