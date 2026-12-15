type Browser = "CHROME" | "EDGE";
type EventItem = { eventId: string; browser: Browser; domain: string; startedAt: string; endedAt: string };
type Segment = { eventId: string; domain: string; browser: Browser; startedAt: number; tabId: number; windowId: number };
type AgentReply = { acceptedEventIds?: string[] };
type PolicyReply = { policy?: { id: string; version: number; websiteAllowlist: string[]; websiteBlocklist: string[]; workingHours: { days: number[]; start: string; end: string; timezone: string } | null } | null; exception?: { reason: string; expiresAt: string } | null };

const NATIVE_HOST = "com.luvetha.workforce_agent";
const SEGMENT_KEY = "activeSegment";
const QUEUE_KEY = "browserActivityQueue";
const MAX_SEGMENT_MS = 2 * 60_000;
const MIN_SEGMENT_MS = 3_000;
const MAX_QUEUE_EVENTS = 5_000;
const BATCH_SIZE = 50;
const DYNAMIC_RULE_IDS = [1, ...Array.from({ length: 500 }, (_, i) => 1000 + i), ...Array.from({ length: 500 }, (_, i) => 2000 + i)];
const browser: Browser = /Edg\//.test(navigator.userAgent) ? "EDGE" : "CHROME";

let isFocused = false;
let idleState: chrome.idle.IdleState = "active";
let focusedWindowId: number | null = null;
let workChain: Promise<void> = Promise.resolve();
let lastProblem: string | null = null;
let policyProblem: string | null = null;
let nativeConnected = false;

function serialize(task: () => Promise<void>): void {
  workChain = workChain.then(task, task).catch(() => {
    lastProblem = "Activity is queued locally while sync is unavailable.";
    void refreshBadge();
  });
}

function getLocalQueue(): Promise<EventItem[]> {
  return chrome.storage.local.get(QUEUE_KEY).then(value => Array.isArray(value[QUEUE_KEY]) ? value[QUEUE_KEY] as EventItem[] : []);
}

async function saveLocalQueue(items: EventItem[]): Promise<void> {
  await chrome.storage.local.set({ [QUEUE_KEY]: items });
  await refreshBadge();
}

async function refreshBadge(): Promise<void> {
  const queue = await getLocalQueue();
  const text = lastProblem || policyProblem ? "!" : queue.length ? String(Math.min(queue.length, 999)) : "";
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: lastProblem ? "#c94f4f" : "#7052d8" });
  await chrome.storage.session.set({ nativeConnected, lastProblem, policyProblem, tracking: Boolean(await readSegment()) });
}

async function readSegment(): Promise<Segment | null> {
  const value = await chrome.storage.session.get(SEGMENT_KEY);
  return value[SEGMENT_KEY] as Segment | null ?? null;
}

async function writeSegment(segment: Segment | null): Promise<void> {
  if (segment) await chrome.storage.session.set({ [SEGMENT_KEY]: segment });
  else await chrome.storage.session.remove(SEGMENT_KEY);
}

async function appendEvent(event: EventItem): Promise<void> {
  const queue = await getLocalQueue();
  if (queue.some(item => item.eventId === event.eventId)) return;
  if (queue.length >= MAX_QUEUE_EVENTS) {
    lastProblem = "Local activity queue is full. Contact IT support before clearing extension data.";
    await refreshBadge();
    throw new Error("Local browser activity queue is full");
  }
  queue.push(event);
  await saveLocalQueue(queue);
}

async function closeSegment(now = Date.now()): Promise<void> {
  const segment = await readSegment();
  if (!segment) return;
  const end = Math.min(now, segment.startedAt + MAX_SEGMENT_MS);
  if (end - segment.startedAt < MIN_SEGMENT_MS) { await writeSegment(null); return; }
  await appendEvent({
    eventId: segment.eventId,
    browser: segment.browser,
    domain: segment.domain,
    startedAt: new Date(segment.startedAt).toISOString(),
    endedAt: new Date(end).toISOString()
  });
  await writeSegment(null);
}

async function startCurrentTab(): Promise<void> {
  if (!isFocused || idleState !== "active") return;
  let windowId = focusedWindowId;
  if (windowId === null) {
    const focused = await chrome.windows.getLastFocused({ populate: false });
    if (!focused.focused || focused.id === undefined) return;
    windowId = focused.id;
    focusedWindowId = windowId;
  }
  const tabs = await chrome.tabs.query({ active: true, windowId });
  const tab = tabs[0];
  if (!tab || tab.id === undefined || tab.incognito || !tab.url) return;
  let domain: string;
  try {
    const url = new URL(tab.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    domain = url.hostname.toLowerCase();
    if (domain.endsWith(".")) domain = domain.slice(0, -1);
    if (!domain || domain.length > 253) return;
    if (!domain.split(".").every(label => label.length > 0 && label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) return;
  } catch { return; }
  await writeSegment({ eventId: crypto.randomUUID(), domain, browser, startedAt: Date.now(), tabId: tab.id, windowId });
}

async function reconcile(): Promise<void> {
  await closeSegment();
  await startCurrentTab();
  await refreshBadge();
}

function sendToNativeHost(message: Record<string, unknown>): Promise<AgentReply> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendNativeMessage(NATIVE_HOST, message, response => {
      const error = chrome.runtime.lastError;
      if (error) { reject(new Error(error.message)); return; }
      resolve((response ?? {}) as AgentReply);
    });
  });
}

async function syncQueue(): Promise<void> {
  const queue = await getLocalQueue();
  if (!queue.length) { nativeConnected = false; await refreshBadge(); return; }
  const batch = queue.slice(0, BATCH_SIZE);
  try {
    const reply = await sendToNativeHost({ protocol: 1, type: "browser-activity-batch", items: batch });
    const batchIds = new Set(batch.map(item => item.eventId));
    const accepted = new Set((reply.acceptedEventIds ?? []).filter(id => batchIds.has(id)));
    if (!accepted.size) throw new Error("Native agent did not acknowledge browser events");
    nativeConnected = true;
    lastProblem = null;
    await saveLocalQueue(queue.filter(item => !accepted.has(item.eventId)));
  } catch {
    nativeConnected = false;
    lastProblem = "Native agent is unavailable; activity remains in the local queue.";
    await refreshBadge();
  }
}

function isWithinWorkingHours(hours: NonNullable<NonNullable<PolicyReply["policy"]>["workingHours"]>): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: hours.timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const day = weekdays[values.weekday ?? ""];
    const now = Number(values.hour) * 60 + Number(values.minute);
    const start = Number(hours.start.slice(0, 2)) * 60 + Number(hours.start.slice(3));
    const end = Number(hours.end.slice(0, 2)) * 60 + Number(hours.end.slice(3));
    return Number.isInteger(day) && hours.days.includes(day) && now >= start && now < end;
  } catch { return false; }
}

async function applyWebsitePolicy(reply: PolicyReply): Promise<void> {
  const policy = reply.exception ? null : reply.policy ?? null;
  const inHours = policy?.workingHours ? isWithinWorkingHours(policy.workingHours) : true;
  const allow = inHours ? policy?.websiteAllowlist.slice(0, 500) ?? [] : [];
  const block = inHours ? policy?.websiteBlocklist.slice(0, 500) ?? [] : [];
  const rules: chrome.declarativeNetRequest.Rule[] = [];
  if (allow.length) rules.push({ id: 1, priority: 1, action: { type: chrome.declarativeNetRequest.RuleActionType.REDIRECT, redirect: { extensionPath: "/blocked.html" } }, condition: { urlFilter: "*", resourceTypes: [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME] } });
  allow.forEach((domain, index) => rules.push({ id: 1000 + index, priority: 2, action: { type: chrome.declarativeNetRequest.RuleActionType.ALLOW }, condition: { urlFilter: `||${domain}^`, resourceTypes: [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME] } }));
  block.forEach((domain, index) => rules.push({ id: 2000 + index, priority: 3, action: { type: chrome.declarativeNetRequest.RuleActionType.REDIRECT, redirect: { extensionPath: "/blocked.html" } }, condition: { urlFilter: `||${domain}^`, resourceTypes: [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME] } }));
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: DYNAMIC_RULE_IDS, addRules: rules });
  await chrome.storage.session.set({ policyVersion: policy?.version ?? null, policyExceptionUntil: reply.exception?.expiresAt ?? null, policyApplied: true });
}

async function syncPolicy(): Promise<void> {
  try {
    const reply = await sendToNativeHost({ protocol: 1, type: "get-browser-policy" }) as AgentReply & PolicyReply;
    if (!("policy" in reply) || !("exception" in reply)) throw new Error("Native host returned no policy payload");
    if (reply.policy && (!Array.isArray(reply.policy.websiteAllowlist) || !Array.isArray(reply.policy.websiteBlocklist))) throw new Error("Policy payload is invalid");
    await applyWebsitePolicy(reply);
    policyProblem = null;
    nativeConnected = true;
  } catch {
    policyProblem = "Policy sync is unavailable; the last valid browser rules remain active.";
    nativeConnected = false;
  }
  await refreshBadge();
}

async function initialize(): Promise<void> {
  chrome.idle.setDetectionInterval(60);
  const [idle, focused] = await Promise.all([
    chrome.idle.queryState(60),
    chrome.windows.getLastFocused({ populate: false })
  ]);
  idleState = idle;
  isFocused = focused.focused;
  focusedWindowId = focused.id ?? null;
  chrome.alarms.create("activity-sample", { periodInMinutes: 1 });
  chrome.alarms.create("policy-refresh", { periodInMinutes: 1 });
  await reconcile();
  await syncPolicy();
  await syncQueue();
}

chrome.runtime.onStartup.addListener(() => serialize(initialize));
chrome.runtime.onInstalled.addListener(() => serialize(initialize));
chrome.tabs.onActivated.addListener(() => serialize(reconcile));
chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === "complete") serialize(reconcile);
});
chrome.tabs.onRemoved.addListener(() => serialize(reconcile));
chrome.windows.onFocusChanged.addListener(windowId => serialize(async () => {
  await closeSegment();
  isFocused = windowId !== chrome.windows.WINDOW_ID_NONE;
  focusedWindowId = isFocused ? windowId : null;
  await startCurrentTab();
  await refreshBadge();
}));
chrome.idle.onStateChanged.addListener(state => serialize(async () => {
  await closeSegment();
  idleState = state;
  await startCurrentTab();
  await refreshBadge();
}));
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === "activity-sample") serialize(async () => { await reconcile(); await syncQueue(); });
  if (alarm.name === "policy-refresh") serialize(syncPolicy);
});

serialize(initialize);
