import { useEffect, useState, type FormEvent } from "react";
import { NavLink, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppWindow, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Copy, Download, ExternalLink, Info, LoaderCircle, LockKeyhole, Monitor, MoreHorizontal, Plus, Search, Shield, ShieldAlert, UserRound, WifiOff, X } from "lucide-react";
import { assignDevice, createDeviceEnrollment, createPolicyException, getAllDevices, getAllEmployees, getDeviceCommandResults, getDeviceEnrollmentStatus, requestDeviceLock, revokeDevice, type DeviceEnrollment, type DeviceRow, type SessionUser } from "./api";

type DeviceStatus = "online" | "idle" | "offline" | "revoked";

function deviceStatus(device: DeviceRow): DeviceStatus {
  if (device.revokedAt) return "revoked";
  if (device.presence !== "ONLINE") return "offline";
  return device.employeePresence === "IDLE" ? "idle" : "online";
}

function initials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase(); }

function lastSeen(date: string | null) {
  if (!date) return "Never";
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} hr ago`;
  return new Date(date).toLocaleString();
}

function DeviceOsIcon({ osName }: { osName: string | null }) {
  if (/mac|apple|darwin/i.test(osName ?? "")) return <svg className="device-os-symbol mac-symbol" viewBox="0 0 24 24" role="img" aria-label="Apple"><path fill="currentColor" d="M17.05 12.54c.02 2.08 1.82 2.77 1.84 2.78-.02.05-.29 1.01-.96 2-.58.86-1.19 1.71-2.14 1.73-.93.02-1.23-.56-2.3-.56-1.08 0-1.42.54-2.3.58-.92.03-1.62-.93-2.2-1.78-1.2-1.73-2.12-4.9-.88-7.04a3.4 3.4 0 0 1 2.86-1.74c.9-.02 1.74.62 2.3.62.55 0 1.6-.77 2.69-.66.45.02 1.72.18 2.54 1.36-.07.04-1.52.89-1.5 2.71ZM15.3 6.95c.48-.58.8-1.38.71-2.18-.69.03-1.53.46-2.03 1.04-.45.51-.84 1.33-.73 2.1.77.06 1.57-.39 2.05-.96Z"/></svg>;
  if (/windows/i.test(osName ?? "")) return <svg className="device-os-symbol windows-symbol" viewBox="0 0 24 24" role="img" aria-label="Windows"><path fill="currentColor" d="M2 4.8 10.8 3.6v7.9H2V4.8Zm9.8-1.35L22 2v9.5H11.8V3.45ZM2 12.7h8.8v7.9L2 19.35V12.7Zm9.8 0H22V22l-10.2-1.45V12.7Z"/></svg>;
  return <Monitor className="device-os-symbol other-symbol" size={23}/>;
}

export function DevicesPage({ user }: { user: SessionUser }) {
  const client = useQueryClient();
  const [searchParams] = useSearchParams();
  const routeSearch = searchParams.get("search") ?? "";
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("search") ?? "");
  const [statusFilter, setStatusFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(6);
  const [showEnrollment, setShowEnrollment] = useState(false);
  const [openActions, setOpenActions] = useState<string | null>(null);
  const [editingAssignmentId, setEditingAssignmentId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const canAssign = user.permissions.includes("DEVICE_ENROLL") && user.permissions.includes("EMPLOYEE_READ");
  const devices = useQuery({ queryKey: ["devices", "all"], queryFn: getAllDevices, refetchInterval: 30_000 });
  const employees = useQuery({ queryKey: ["employees", "all"], queryFn: getAllEmployees, enabled: canAssign });
  const commandResults = useQuery({ queryKey: ["device-command-results"], queryFn: getDeviceCommandResults, enabled: user.permissions.includes("DEVICE_COMMAND"), refetchInterval: 30_000 });
  useEffect(() => { setSearch(routeSearch); setPage(1); }, [routeSearch]);

  function changed(message: string) {
    setActionError("");
    setActionMessage(message);
    setOpenActions(null);
    void client.invalidateQueries({ queryKey: ["devices"] });
    void client.invalidateQueries({ queryKey: ["dashboard"] });
    void client.invalidateQueries({ queryKey: ["device-command-results"] });
  }
  function failed(error: Error) { setActionMessage(""); setActionError(error.message); }

  const assignment = useMutation({ mutationFn: ({ deviceId, employeeId }: { deviceId: string; employeeId: string | null }) => assignDevice(deviceId, employeeId), onSuccess: () => { setEditingAssignmentId(null); changed("Device assignment saved."); }, onError: failed });
  const revoke = useMutation({ mutationFn: revokeDevice, onSuccess: () => changed("Device access revoked."), onError: failed });
  const remoteLock = useMutation({ mutationFn: ({ deviceId, reason }: { deviceId: string; reason: string }) => requestDeviceLock(deviceId, { reason }), onSuccess: result => changed(`Lock request queued until ${new Date(result.expiresAt).toLocaleTimeString()}.`), onError: failed });
  const exception = useMutation({ mutationFn: ({ deviceId, reason }: { deviceId: string; reason: string }) => createPolicyException(deviceId, reason), onSuccess: () => { changed("Four-hour policy exception created."); void client.invalidateQueries({ queryKey: ["policies"] }); }, onError: failed });

  function lockDevice(device: DeviceRow) {
    setOpenActions(null);
    const reason = window.prompt(`Reason for remotely locking ${device.name}:`);
    if (!reason?.trim()) return;
    if (window.confirm(`Send a workstation lock request to ${device.name}?`)) remoteLock.mutate({ deviceId: device.id, reason: reason.trim() });
  }
  function grantException(device: DeviceRow) {
    setOpenActions(null);
    const reason = window.prompt(`Reason for a four-hour policy exception on ${device.name}:`);
    if (!reason?.trim()) return;
    if (window.confirm(`Grant a four-hour exception for ${device.name}?`)) exception.mutate({ deviceId: device.id, reason: reason.trim() });
  }
  function revokeDeviceAccess(device: DeviceRow) {
    setOpenActions(null);
    if (window.confirm(`Revoke access for ${device.name}? The agent will no longer be able to report.`)) revoke.mutate(device.id);
  }

  const allDevices = devices.data ?? [];
  const statuses = allDevices.map(deviceStatus);
  const onlineCount = statuses.filter(status => status === "online").length;
  const idleCount = statuses.filter(status => status === "idle").length;
  const offlineCount = statuses.filter(status => status === "offline" || status === "revoked").length;
  const departments = [...new Set(allDevices.map(device => device.employee?.department?.name ?? "Unassigned"))].sort();
  const queryText = search.trim().toLocaleLowerCase();
  const filtered = allDevices.filter(device => {
    const matchesSearch = !queryText || `${device.name} ${device.employee?.name ?? ""} ${device.employee?.email ?? ""} ${device.osName ?? ""}`.toLocaleLowerCase().includes(queryText);
    const matchesStatus = statusFilter === "all" || deviceStatus(device) === statusFilter || (statusFilter === "offline" && deviceStatus(device) === "revoked");
    const matchesDepartment = departmentFilter === "all" || (device.employee?.department?.name ?? "Unassigned") === departmentFilter;
    return matchesSearch && matchesStatus && matchesDepartment;
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const busy = assignment.isPending || revoke.isPending || remoteLock.isPending || exception.isPending;

  return <div className="workguard-devices">
    <section className="wg-device-metrics">{[
      { label: "Total Devices", value: allDevices.length, icon: Monitor, tone: "blue" },
      { label: "Online", value: onlineCount, icon: Monitor, tone: "green" },
      { label: "Idle", value: idleCount, icon: Clock3, tone: "orange" },
      { label: "Offline", value: offlineCount, icon: WifiOff, tone: "red" }
    ].map(({ label, value, icon: Icon, tone }) => <article className={`wg-device-metric ${tone}`} key={label}><i><Icon size={37}/></i><span><b>{label}</b><strong>{devices.isPending ? "–" : value}</strong></span></article>)}</section>

    <section className="wg-device-toolbar">
      <label className="wg-device-search"><Search size={22}/><input aria-label="Search devices" placeholder="Search devices..." maxLength={100} value={search} onChange={event => { setSearch(event.target.value); setPage(1); }}/></label>
      <label className="wg-device-filter"><b>Status</b><select value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); }}><option value="all">All Statuses</option><option value="online">Online</option><option value="idle">Idle</option><option value="offline">Offline</option><option value="revoked">Revoked</option></select></label>
      <label className="wg-device-filter"><b>Department</b><select value={departmentFilter} onChange={event => { setDepartmentFilter(event.target.value); setPage(1); }}><option value="all">All Departments</option>{departments.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
      {user.permissions.includes("DEVICE_ENROLL") && <button className="wg-add-device" onClick={() => setShowEnrollment(true)}><Plus size={23}/>Add Device</button>}
    </section>

    {actionError && <div className="error-panel device-error"><ShieldAlert size={18}/><div><strong>Device action failed</strong><p>{actionError}</p></div><button type="button" className="wg-message-close" onClick={() => setActionError("")} aria-label="Dismiss error"><X size={16}/></button></div>}
    {actionMessage && <div className="wg-device-success"><CheckCircle2 size={18}/>{actionMessage}<button type="button" onClick={() => setActionMessage("")} aria-label="Dismiss message"><X size={16}/></button></div>}
    {user.permissions.includes("DEVICE_COMMAND") && <section className="wg-device-table-card"><h2>Recent Device Commands</h2>{commandResults.isError?<p>{commandResults.error.message}</p>:commandResults.isPending?<p>Loading command results…</p>:commandResults.data?.items.length?<div className="wg-device-table-wrap"><table className="wg-device-table"><thead><tr><th>Device</th><th>Command</th><th>Status</th><th>Result</th><th>Requested</th><th>Completed</th></tr></thead><tbody>{commandResults.data.items.map(item=><tr key={item.id}><td>{item.device.name}</td><td>{item.type}</td><td>{item.status}</td><td>{item.result??"—"}</td><td>{new Date(item.requestedAt).toLocaleString()}</td><td>{item.completedAt?new Date(item.completedAt).toLocaleString():"Pending"}</td></tr>)}</tbody></table></div>:<p>No device commands have been issued.</p>}</section>}
    {devices.isError ? <div className="error-panel"><ShieldAlert size={20}/><div><strong>Device records are unavailable</strong><p>{devices.error.message}</p><button className="text-button" onClick={() => void devices.refetch()}>Try again</button></div></div> : <section className="wg-device-table-card"><div className="wg-device-table-wrap"><table className="wg-device-table"><thead><tr><th>Device Name</th><th>Assigned To</th><th>OS</th><th>Status</th><th>Last Seen</th><th>Agent Version</th><th>Actions</th></tr></thead><tbody>{visible.map(device => {
      const status = deviceStatus(device);
      const assignedEmployee = employees.data?.find(employee => employee.id === device.employeeId);
      return <tr key={device.id}><td><strong>{device.name}</strong></td><td>
        {editingAssignmentId === device.id ? <div className="wg-device-assignment-edit">
          <select className="wg-device-assignment" aria-label={`Assign ${device.name} to employee`} value={device.employeeId ?? ""} disabled={busy || employees.isPending || employees.isError} onChange={event => assignment.mutate({ deviceId: device.id, employeeId: event.target.value || null })}>
            <option value="">Unassigned</option>
            {device.employeeId && (!assignedEmployee || assignedEmployee.status !== "ACTIVE") && <option value={device.employeeId}>{device.employee?.name ?? "Current employee"}</option>}
            {employees.data?.filter(employee => employee.status === "ACTIVE").map(employee => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
          </select>
          <button type="button" className="wg-device-assignment-cancel" disabled={busy} onClick={() => setEditingAssignmentId(null)}>Cancel</button>
        </div> : <div className="wg-assigned-person">{device.employee ? <><i>{initials(device.employee.name)}</i><span><b>{device.employee.name}</b><small>{device.employee.employeeNumber ?? device.employee.externalId ?? device.employee.email}</small></span></> : <span className="wg-unassigned">Unassigned</span>}</div>}
      </td><td><span className={`wg-os ${/mac|apple/i.test(device.osName ?? "") ? "mac" : "windows"}`}><DeviceOsIcon osName={device.osName}/><span>{[device.osName, device.osVersion].filter(Boolean).join(" ") || "Unknown OS"}</span></span></td><td><em className={`wg-device-status ${status}`}><i/>{status[0].toUpperCase() + status.slice(1)}</em></td><td>{lastSeen(device.lastConnectedAt)}</td><td>{device.agentVersion ?? "—"}</td><td><div className="wg-device-action-wrap"><button className="wg-device-action" aria-label={`Device actions for ${device.name}`} aria-expanded={openActions === device.id} onClick={() => setOpenActions(openActions === device.id ? null : device.id)}><MoreHorizontal size={21}/></button>{openActions === device.id && <div className="wg-device-menu">{canAssign && !device.revokedAt && <button disabled={busy || employees.isPending || employees.isError} onClick={() => { setOpenActions(null); setEditingAssignmentId(device.id); }}><UserRound size={14}/>{device.employeeId ? "Change assignment" : "Assign employee"}</button>}{user.permissions.includes("APPLICATION_ACTIVITY_READ") && <NavLink to={`/applications?deviceId=${encodeURIComponent(device.id)}`} onClick={() => setOpenActions(null)}><AppWindow size={14}/>View activity</NavLink>}{!device.revokedAt && user.permissions.includes("DEVICE_COMMAND") && <button disabled={busy} onClick={() => lockDevice(device)}><LockKeyhole size={14}/>Lock device</button>}{!device.revokedAt && user.permissions.includes("POLICY_MANAGE") && <button disabled={busy} onClick={() => grantException(device)}><Shield size={14}/>Policy exception</button>}{!device.revokedAt && user.permissions.includes("DEVICE_REVOKE") && <button className="danger" disabled={busy} onClick={() => revokeDeviceAccess(device)}><LockKeyhole size={14}/>Revoke device</button>}{(!canAssign || !!device.revokedAt) && !user.permissions.includes("APPLICATION_ACTIVITY_READ") && (device.revokedAt || !user.permissions.some(permission => ["DEVICE_COMMAND", "POLICY_MANAGE", "DEVICE_REVOKE"].includes(permission))) && <span>No actions available</span>}</div>}</div></td></tr>;
    })}</tbody></table>{devices.isPending && <div className="wg-devices-loading"><LoaderCircle className="spin" size={18}/>Loading devices...</div>}{!devices.isPending && visible.length === 0 && <div className="wg-devices-loading">{allDevices.length === 0 ? "No devices enrolled yet. Add a device to create an enrollment token." : "No devices match these filters."}</div>}</div><footer className="wg-device-pagination"><span>Showing {filtered.length ? (currentPage - 1) * pageSize + 1 : 0} to {Math.min(currentPage * pageSize, filtered.length)} of {filtered.length} devices</span><div><label>Rows per page:<select value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}><option>6</option><option>10</option><option>20</option></select></label><button aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage(value => Math.max(1, value - 1))}><ChevronLeft size={20}/></button>{Array.from({ length: Math.min(3, pageCount) }, (_, index) => index + 1).map(value => <button key={value} className={currentPage === value ? "current" : ""} onClick={() => setPage(value)}>{value}</button>)}<button aria-label="Next page" disabled={currentPage === pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}><ChevronRight size={20}/></button></div></footer></section>}
    {employees.isError && canAssign && <div className="error-panel"><ShieldAlert size={18}/><div><strong>Employee assignments are unavailable</strong><p>{employees.error.message}</p><button className="text-button" onClick={() => void employees.refetch()}>Try again</button></div></div>}
    {showEnrollment && <DeviceEnrollmentWizard user={user} onClose={() => setShowEnrollment(false)} onRegistered={() => { setShowEnrollment(false); void client.invalidateQueries({ queryKey: ["devices"] }); }}/>}
  </div>;
}

function DeviceEnrollmentWizard({ user, onClose, onRegistered }: { user: SessionUser; onClose: () => void; onRegistered: () => void }) {
  const [step, setStep] = useState(1);
  const [deviceName, setDeviceName] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [enrollment, setEnrollment] = useState<DeviceEnrollment | null>(null);
  const [copied, setCopied] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [error, setError] = useState("");
  const canReadEmployees = user.permissions.includes("EMPLOYEE_READ");
  const employees = useQuery({ queryKey: ["employees", "all"], queryFn: getAllEmployees, enabled: canReadEmployees });
  const create = useMutation({ mutationFn: createDeviceEnrollment, onSuccess: result => { setEnrollment(result); setError(""); setStep(2); }, onError: issue => setError(issue instanceof Error ? issue.message : "Could not create an enrollment token") });
  const status = useQuery({ queryKey: ["device-enrollment", enrollment?.enrollmentId], queryFn: () => getDeviceEnrollmentStatus(enrollment!.enrollmentId), enabled: !!enrollment, refetchInterval: query => query.state.data?.consumedAt ? false : 5000 });
  const registered = !!status.data?.consumedAt;
  const expired = !!enrollment && Date.now() >= new Date(status.data?.expiresAt ?? enrollment.expiresAt).getTime();

  useEffect(() => { if (registered) setStep(3); }, [registered]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    create.mutate({ deviceName: deviceName.trim(), employeeId: employeeId || undefined });
  }
  async function copyToken() {
    if (!enrollment) return;
    try { await navigator.clipboard.writeText(enrollment.enrollmentToken); setCopied(true); setError(""); }
    catch { setError("Clipboard access is unavailable. Select and copy the token manually."); }
  }
  function generateAgain() { setEnrollment(null); setCopied(false); setStep(1); setError(""); }

  return <div className="device-wizard-page"><div className="device-wizard-heading"><button type="button" onClick={onClose} aria-label="Back to devices"><ChevronLeft size={25}/></button><div><h1>Add Device</h1><p>Create an enrollment token, then register the Windows device.</p></div></div>
    <div className="device-wizard-steps">{[{ n: 1, label: "Device details" }, { n: 2, label: "Install & Register" }, { n: 3, label: "Complete" }].map(item => <div className={`device-wizard-step ${step === item.n ? "active" : step > item.n ? "done" : ""}`} key={item.n}><i>{step > item.n ? "✓" : item.n}</i><b>{item.label}</b></div>)}</div>
    {step === 1 && <div className="device-wizard-grid"><section className="device-wizard-card device-wizard-form-card"><h2>Device details</h2><form onSubmit={submit}><label>Device Name <b>*</b><input value={deviceName} onChange={event => setDeviceName(event.target.value)} minLength={1} maxLength={120} required placeholder="e.g. LAP-DEV-05"/></label>{canReadEmployees && <label>Employee<select value={employeeId} onChange={event => setEmployeeId(event.target.value)} disabled={employees.isPending || employees.isError}><option value="">Unassigned — assign later</option>{employees.data?.filter(employee => employee.status === "ACTIVE").map(employee => <option key={employee.id} value={employee.id}>{employee.name}{employee.employeeNumber ? ` (${employee.employeeNumber})` : ""}</option>)}</select></label>}<div className="device-wizard-platform"><Monitor size={20}/><span>Supported agent platform: Windows</span></div>{employees.isError && <div className="inline-error">Employee directory is unavailable. You can create an unassigned token and assign the device later.</div>}{error && <div className="inline-error"><X size={15}/>{error}</div>}<button className="device-wizard-next" disabled={create.isPending}>{create.isPending ? <LoaderCircle className="spin" size={17}/> : null}Create enrollment token <ChevronRight size={20}/></button></form></section><InstallationInstructions guideOpen={guideOpen} onToggleGuide={() => setGuideOpen(open => !open)}/></div>}
    {step === 2 && enrollment && <div className="device-wizard-grid"><section className="device-wizard-card device-wizard-form-card"><h2>One-time enrollment token</h2><div className="device-wizard-token-label">Device</div><div className="device-wizard-token-device">{deviceName}</div><div className="device-wizard-token-label">Assigned employee</div><div className="device-wizard-token-device">{employees.data?.find(employee => employee.id === employeeId)?.name ?? "Unassigned"}</div><div className="device-wizard-token-label">Token</div><textarea className="device-wizard-token" readOnly value={enrollment.enrollmentToken} onFocus={event => event.currentTarget.select()}/><button className="device-wizard-guide" type="button" onClick={() => void copyToken()}><Copy size={18}/>{copied ? "Copied" : "Copy token"}</button><p className="device-wizard-expiry">Valid until {new Date(enrollment.expiresAt).toLocaleString()}</p>{registered ? <div className="wg-device-success"><CheckCircle2 size={18}/>Device registered successfully.</div> : expired ? <div className="inline-error">This token expired. Generate a new one to continue.</div> : <div className="device-wizard-waiting"><LoaderCircle className="spin" size={18}/>Waiting for the device to register...</div>}{status.isError && <div className="inline-error">Could not check enrollment status: {status.error.message}<button type="button" className="text-button" onClick={() => void status.refetch()}>Retry</button></div>}{error && <div className="inline-error">{error}</div>}{expired && !registered && <button type="button" className="device-wizard-next" onClick={generateAgain}>Generate new token <ChevronRight size={20}/></button>}</section><InstallationInstructions guideOpen={guideOpen} onToggleGuide={() => setGuideOpen(open => !open)}/></div>}
    {step === 3 && <section className="device-wizard-complete"><div><i>✓</i><h2>Device registered</h2><p>{deviceName} is enrolled. Its live status and employee assignment are now available in the Devices list.</p><button className="device-wizard-next" onClick={onRegistered}>View devices <ChevronRight size={20}/></button></div></section>}
  </div>;
}

function InstallationInstructions({ guideOpen, onToggleGuide }: { guideOpen: boolean; onToggleGuide: () => void }) {
  return <section className="device-wizard-card device-wizard-instructions"><h2>Installation &amp; Registration Instructions</h2><ol><li><i>1</i><span>Publish the Windows EnrollmentTool and SessionAgent from the project source.</span></li><li><i>2</i><span>Run EnrollmentTool on the managed Windows device and enter the one-time token.</span></li><li><i>3</i><span>Install and start SessionAgent for the signed-in employee. The device appears here after registration.</span></li></ol><div className="device-wizard-buttons"><button className="device-wizard-download" type="button" disabled title="No Windows installer package has been published yet."><Download size={20}/>Agent package unavailable</button><button className="device-wizard-guide" type="button" onClick={onToggleGuide}><ExternalLink size={19}/>{guideOpen ? "Hide" : "View"} installation guide</button></div>{guideOpen && <div className="device-wizard-guide-text"><b>Project instructions</b><p>See desktop-agent/README.md. Publish EnrollmentTool and SessionAgent for Windows, run EnrollmentTool with the token, then install and start SessionAgent.</p></div>}<div className="device-wizard-note"><Info size={22}/><span>Tokens expire after 15 minutes and can register one device. Creating a token does not enroll a device until EnrollmentTool uses it.</span></div></section>;
}
