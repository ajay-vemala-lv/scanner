import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AppWindow, ChevronLeft, LoaderCircle, Monitor, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { getApplicationActivity, type SessionUser } from "./api";
import { LiveApplicationIcon } from "./LiveApplicationIcon";

export function ApplicationActivityPage({ user }: { user: SessionUser }) {
  const location = useLocation();
  const deviceId = new URLSearchParams(location.search).get("deviceId") || undefined;
  // A device change starts with its latest intervals and a fresh search.
  return <ApplicationActivityView key={deviceId ?? "all"} deviceId={deviceId} user={user} />;
}

function ApplicationActivityView({ deviceId, user }: { deviceId?: string; user: SessionUser }) {
  const [search, setSearch] = useState("");
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const cursor = cursorStack.at(-1);
  const query = useQuery({
    queryKey: ["application-activity", deviceId, search, cursor],
    queryFn: () => getApplicationActivity(search, cursor, deviceId),
    refetchInterval: 15_000
  });
  const device = query.data?.device;
  const items = query.data?.items ?? [];
  function refreshLatest() {
    if (cursorStack.length) setCursorStack([]);
    else void query.refetch();
  }

  return <>
    <nav className="module-nav" aria-label="Related workspace pages">
      {user.permissions.includes("BROWSER_ACTIVITY_READ") && <NavLink to="/browser">Browser activity</NavLink>}
      <NavLink to={deviceId ? `/applications?deviceId=${encodeURIComponent(deviceId)}` : "/applications"} end>Application usage</NavLink>
    </nav>
    <div className="page-heading application-heading">
      <div>
        <div className="eyebrow">MANAGED WINDOWS DEVICES</div>
        <h1>Application usage</h1>
        <p className="muted">Foreground applications and active intervals. Each row is one usage interval.</p>
      </div>
      <div className="heading-actions application-controls">
        <label className="employee-search"><Search size={15} /><input aria-label="Search application names" placeholder="Search executable names" maxLength={160} value={search} onChange={event => { setSearch(event.target.value); setCursorStack([]); }} /></label>
        <button type="button" className="secondary-button" disabled={query.isFetching} onClick={refreshLatest}><RefreshCw size={14} className={query.isFetching ? "spin" : undefined} />Refresh</button>
      </div>
    </div>
    <div className="application-scope">
      <span><Monitor size={15} />{device ? device.name : deviceId ? "Selected device" : "All accessible devices"}</span>
      {deviceId && <NavLink className="text-button" to="/applications"><ChevronLeft size={13} />All devices' activity</NavLink>}
      <span className="application-refresh" aria-live="polite">{query.isFetching ? "Updating..." : query.isError ? "Refresh failed" : "Refreshes every 15 seconds"}</span>
    </div>
    {device && <section className="panel application-device-status" aria-label="Device reporting status">
      <div><span>Device connection</span><strong className={device.revokedAt ? "" : device.presence === "ONLINE" ? "application-online" : ""}>{device.revokedAt ? "Revoked" : device.presence === "ONLINE" ? "Online" : "Offline"}</strong><small>Last heartbeat: {timestamp(device.lastConnectedAt)}</small></div>
      <div><span>Latest application upload</span><strong>{device.lastApplicationReceivedAt ? timestamp(device.lastApplicationReceivedAt) : "Waiting for the first upload"}</strong><small>{device.lastApplicationReceivedAt ? "Time the server received the latest retained application record." : "A heartbeat alone does not confirm application reporting."}</small></div>
    </section>}
    {device?.revokedAt && <div className="application-notice">Device access is revoked. Existing activity remains available; new uploads are blocked.</div>}
    {query.isError && <div className="error-panel application-error" role="alert"><ShieldAlert size={20} /><div><strong>Application usage is unavailable</strong><p>{query.error.message}</p>{query.data && <p>Previously loaded records are shown below and may be out of date.</p>}<button className="text-button" onClick={() => void query.refetch()}>Try again</button></div></div>}
    {query.isPending ? <div className="page-loading"><LoaderCircle className="spin" />Loading application usage...</div> : query.data && (!items.length ? <section className="panel application-empty">
      <div className="empty-icon"><AppWindow size={20} /></div>
      <h2>{search ? "No matching applications" : "No application activity yet"}</h2>
      {search ? <><p>No intervals match this executable name{device ? ` on ${device.name}` : ""}.</p><button className="text-button" onClick={() => { setSearch(""); setCursorStack([]); }}>Clear search</button></> : device?.revokedAt ? <p>This device has no retained application intervals. Its revoked credential cannot upload new activity.</p> : <>
        <p>{device ? `To see activity from ${device.name}:` : "To see activity from an enrolled Windows device:"}</p>
        <ol>
          <li>Enroll the device, then run SessionAgent on that same computer in the enrolled Windows user account.</li>
          <li>Use an application actively for at least one minute with the backend reachable.</li>
          <li>Keep this page open. Uploaded intervals appear automatically after the next refresh.</li>
        </ol>
        <p className="application-empty-note">Enrollment does not start the agent. Offline activity is queued locally and sent when the connection returns.</p>
      </>}
    </section> : <div className="panel table-panel"><table className="application-table"><thead><tr><th>APPLICATION</th><th>EMPLOYEE</th><th>DEVICE</th><th>ACTIVE TIME</th><th>STARTED</th><th>ENDED</th></tr></thead><tbody>{items.map(item => <tr key={item.id}>
      <td><div className="domain-cell"><LiveApplicationIcon name={item.executableName}/><strong>{item.executableName}</strong></div></td>
      <td>{item.employee ? <div className="employee-compact"><strong>{item.employee.name}</strong><span>{item.employee.email}</span></div> : "Unassigned"}</td>
      <td>{item.device.name}</td><td>{intervalDuration(item.durationSeconds)}</td><td>{timestamp(item.startedAt)}</td><td>{timestamp(item.endedAt)}</td>
    </tr>)}</tbody></table>
      <div className="table-pagination"><span>{cursor ? "Older foreground application intervals" : "Latest foreground application intervals"}</span><div>{cursor && <button className="secondary-button" disabled={query.isFetching} onClick={() => setCursorStack([])}>Latest</button>}<button className="secondary-button" disabled={!cursorStack.length || query.isFetching} onClick={() => setCursorStack(stack => stack.slice(0, -1))}>Previous</button><button className="secondary-button" disabled={!query.data?.nextCursor || query.isFetching} onClick={() => { if (query.data?.nextCursor) setCursorStack(stack => [...stack, query.data.nextCursor!]); }}>Next</button></div></div>
    </div>)}
    <p className="application-footnote">Only the app in the foreground is recorded while the user is active. Background processes, window titles, keystrokes, and document content are not collected.</p>
  </>;
}

function timestamp(value: string | null) { return value ? new Date(value).toLocaleString() : "Never"; }
function intervalDuration(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const remainder = total % 60;
  return hours ? `${hours}h ${minutes}m ${remainder}s` : minutes ? `${minutes}m ${remainder}s` : `${remainder}s`;
}
