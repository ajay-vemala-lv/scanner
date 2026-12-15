async function renderStatus(): Promise<void> {
  const [session, local] = await Promise.all([
    chrome.storage.session.get(["tracking", "nativeConnected", "lastProblem", "policyProblem", "policyVersion", "policyExceptionUntil", "policyApplied"]),
    chrome.storage.local.get("browserActivityQueue")
  ]);
  const queued = Array.isArray(local.browserActivityQueue) ? local.browserActivityQueue.length : 0;
  const tracking = Boolean(session.tracking);
  const state = document.getElementById("state");
  const dot = document.getElementById("dot");
  const queue = document.getElementById("queued");
  const connection = document.getElementById("connection");
  const policy = document.getElementById("policy");
  const message = document.getElementById("message");
  if (state) state.textContent = tracking ? "Monitoring disclosed work activity" : "No active work tab is being timed";
  if (dot) dot.classList.toggle("off", !tracking);
  if (queue) queue.textContent = String(queued);
  if (connection) connection.textContent = session.nativeConnected ? "Connected" : "Waiting";
  if (policy) policy.textContent = typeof session.policyExceptionUntil === "string" ? `Exception until ${new Date(session.policyExceptionUntil).toLocaleTimeString()}` : typeof session.policyVersion === "number" ? `Applied · v${session.policyVersion}` : session.policyApplied ? "No active rules" : "Waiting for sync";
  if (message && typeof (session.policyProblem ?? session.lastProblem) === "string") message.textContent = session.policyProblem ?? session.lastProblem as string;
}

void renderStatus();
