import { useState, type FormEvent } from "react";
import { ApplicationActivityPage } from "./ApplicationActivity";
import { LiveApplicationIcon } from "./LiveApplicationIcon";
import { WebsiteLogo } from "./WebsiteLogo";
import { EmployeeActivityPage } from "./EmployeeActivityPage";
import { DevicesPage } from "./DevicesPage";
import { ScreenshotGalleryPage } from "./ScreenshotGalleryPage";
import { RestrictionsDashboard } from "./RestrictionsDashboard";
import { AlertsDashboard } from "./AlertsDashboard";
import ReportsDashboard from "./ReportsDashboard";
import { NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, AppWindow, Bell, Building2, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock3, Command, FileBarChart2, Globe2, LayoutDashboard, Layers3, LoaderCircle, LockKeyhole, LogOut, Monitor, PauseCircle, Plus, Search, Settings, Shield, ShieldAlert, Trash2, Users, X, ScanLine, AlertTriangle, UserRound, CalendarDays, Grid2X2, WifiOff, MoreHorizontal, Info, BellRing, Database, HardDrive, Info as InfoIcon, Network, Save, Clock } from "lucide-react";
import { createDepartment, createEmployee, createPolicy, deleteDepartment, getAllEmployees, getAuditLogs, getBrowserActivity, getApplicationActivity, getDepartments, getDevices, getEmployees, getPolicies, getPolicyVersions, getRolePermissions, getSession, getSummary, rollbackPolicy, saveRolePermissions, signIn, signOut, updateDepartment, updateEmployee, updatePolicy, type DepartmentRow, type EmployeeRow, type PolicyRow, type RolePermissionConfig, type SessionUser } from "./api";
import type { CreatePolicyInput, Permission } from "@luvetha/shared";

const navItems = [
  { label: "Dashboard", to: "/", icon: LayoutDashboard, permissions: ["DASHBOARD_READ"] },
  { label: "Employees", to: "/employees", icon: Users, permissions: ["EMPLOYEE_READ"] },
  { label: "Devices", to: "/devices", icon: Monitor, permissions: ["DEVICE_READ"] },
  { label: "Live Activity", to: "/browser", icon: Activity, permissions: ["BROWSER_ACTIVITY_READ", "APPLICATION_ACTIVITY_READ"] },
  { label: "Screenshots", to: "/screenshots", icon: ScanLine, permissions: ["REPORT_READ"] },
  { label: "Restrictions", to: "/restrictions", icon: Grid2X2, permissions: ["POLICY_MANAGE"] },
  { label: "Policies", to: "/policies", icon: Shield, permissions: ["POLICY_MANAGE"] },
  { label: "Reports", to: "/reports", icon: FileBarChart2, permissions: ["REPORT_READ"] },
  { label: "Alerts", to: "/notifications", icon: Bell, permissions: ["DASHBOARD_READ"] },
  { label: "Settings", to: "/settings", icon: Settings, permissions: ["ROLE_PERMISSION_MANAGE"] }
];

export default function App() {
  const queryClient = useQueryClient();
  const session = useQuery({ queryKey: ["session"], queryFn: getSession, retry: false });
  const logout = useMutation({ mutationFn: signOut, onSettled: () => { queryClient.clear(); void queryClient.invalidateQueries({ queryKey: ["session"] }); } });
  if (session.isPending) return <div className="screen-center"><LoaderCircle className="spin" size={24} /><span>Checking your session</span></div>;
  if (!session.data) return <LoginScreen onSuccess={user => queryClient.setQueryData(["session"], user)} />;
  return <Shell user={session.data} onLogout={() => logout.mutate()}><Routes><Route path="/" element={<PermissionGate user={session.data} permission="DASHBOARD_READ"><Dashboard /></PermissionGate>} /><Route path="/employees/:employeeId/activity" element={<PermissionGate user={session.data} permission="EMPLOYEE_READ"><EmployeeActivityPage user={session.data} /></PermissionGate>} /><Route path="/employees" element={<PermissionGate user={session.data} permission="EMPLOYEE_READ"><EmployeesPage user={session.data} /></PermissionGate>} /><Route path="/devices" element={<PermissionGate user={session.data} permission="DEVICE_READ"><DevicesPage user={session.data} /></PermissionGate>} /><Route path="/browser" element={<PermissionGate user={session.data} permission="BROWSER_ACTIVITY_READ"><BrowserActivityPage user={session.data} /></PermissionGate>} /><Route path="/applications" element={<PermissionGate user={session.data} permission="APPLICATION_ACTIVITY_READ"><ApplicationActivityPage user={session.data} /></PermissionGate>} /><Route path="/screenshots" element={<PermissionGate user={session.data} permission="REPORT_READ" allowedRoles={["SUPER_ADMIN", "ORG_ADMIN", "IT_ADMIN"]}><ScreenshotsPage /></PermissionGate>} /><Route path="/reports" element={<PermissionGate user={session.data} permission="REPORT_READ"><ReportsPage user={session.data} /></PermissionGate>} /><Route path="/restrictions" element={<PermissionGate user={session.data} permission="POLICY_MANAGE"><RestrictionsDashboard user={session.data} /></PermissionGate>} /><Route path="/policies" element={<PermissionGate user={session.data} permission="POLICY_MANAGE"><PolicyOverviewPage /></PermissionGate>} /><Route path="/device-policies" element={<PermissionGate user={session.data} permission="POLICY_MANAGE"><PoliciesPage user={session.data} /></PermissionGate>} /><Route path="/website-policies" element={<PermissionGate user={session.data} permission="POLICY_MANAGE"><PoliciesPage user={session.data} /></PermissionGate>} /><Route path="/app-policies" element={<PermissionGate user={session.data} permission="POLICY_MANAGE"><PoliciesPage user={session.data} /></PermissionGate>} /><Route path="/idle" element={<PermissionGate user={session.data} permission="POLICY_MANAGE"><PoliciesPage user={session.data} /></PermissionGate>} /><Route path="/notifications" element={<PermissionGate user={session.data} permission="DASHBOARD_READ"><NotificationsPage /></PermissionGate>} /><Route path="/audit" element={<PermissionGate user={session.data} permission="AUDIT_LOG_READ"><AuditLogPage /></PermissionGate>} /><Route path="/settings" element={<PermissionGate user={session.data} permission="ROLE_PERMISSION_MANAGE"><SettingsPage user={session.data} /></PermissionGate>} /><Route path="*" element={<UnavailablePage />} /></Routes></Shell>;
}

function PermissionGate({ user, permission, children, allowedRoles }: { user: SessionUser; permission: Permission; children: React.ReactNode; allowedRoles?: string[] }) {
  return user.permissions.includes(permission) && (!allowedRoles || allowedRoles.includes(user.role)) ? <>{children}</> : <div className="error-panel"><ShieldAlert size={20} /><div><strong>Access not available</strong><p>Your current role does not have permission to view this page.</p></div></div>;
}

function LoginScreen({ onSuccess }: { onSuccess: (user: SessionUser) => void }) {
  const [error, setError] = useState("");
  const mutation = useMutation({ mutationFn: signIn, onSuccess: onSuccess, onError: e => setError(e instanceof Error ? e.message : "Unable to sign in") });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const form = new FormData(event.currentTarget);
    mutation.mutate({ email: String(form.get("email")), password: String(form.get("password")) });
  }
  return <main className="login-page"><section className="login-card"><img className="login-brand-logo" src="/prodlens-logo.png" alt="ProdLens | See How Teams Work" /><h1>Welcome back</h1><p className="muted">Sign in to your management workspace.</p><form onSubmit={submit} className="login-form"><label>Email address<input name="email" type="email" autoComplete="username" required placeholder="name@company.com" /></label><label>Password<input name="password" type="password" autoComplete="current-password" required placeholder="Enter your password" /></label>{error && <div className="inline-error"><X size={15} />{error}</div>}<button className="primary-button full" disabled={mutation.isPending}>{mutation.isPending ? <LoaderCircle className="spin" size={17} /> : null}Sign in</button></form><div className="login-foot"><LockKeyhole size={14} />Protected administrator access</div></section><div className="login-note">Monitoring is limited to enrolled company devices and approved work activity.</div></main>;
}

function Shell({ user, onLogout, children }: { user: SessionUser; onLogout: () => void; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [profileOpen, setProfileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  function submitSearch(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const value = searchTerm.trim(); if (value) navigate(`/devices?search=${encodeURIComponent(value)}`); }
  return <div className={`app-shell ${collapsed ? "is-collapsed" : ""}`}><aside className="sidebar"><div className="sidebar-top"><div className="sidebar-brand-logo"><img src="/prodlens-logo.png" alt="ProdLens | See How Teams Work" /></div><button className="collapse-button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>{collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}</button></div><div className="org-switch"><span className="org-icon"><Building2 size={16} /></span>{!collapsed && <><span className="org-name">{user.organization}</span><ChevronDown size={14} className="org-chevron" /></>}</div><nav className="main-nav" aria-label="Main navigation"><div className="nav-caption">WORKSPACE</div>{navItems.filter(item => item.permissions.some(permission => user.permissions.includes(permission as Permission)) && (item.label !== "Screenshots" || ["SUPER_ADMIN", "ORG_ADMIN", "IT_ADMIN"].includes(user.role))).map(({ label, to, icon: Icon }) => <NavLink key={label} to={label === "Live Activity" && !user.permissions.includes("BROWSER_ACTIVITY_READ") ? "/applications" : to} end={to === "/"} title={collapsed ? label : undefined} className={({ isActive }) => `nav-link ${isActive || (label === "Live Activity" && ["/browser", "/applications"].includes(location.pathname)) || (label === "Restrictions" && location.pathname.includes("polic")) ? "active" : ""}`}><Icon size={17} strokeWidth={1.8} /><span>{label}</span></NavLink>)}</nav><div className="sidebar-bottom">{user.permissions.includes("DASHBOARD_READ") && <NavLink to="/notifications" className="help-link"><Bell size={17} /><span>Notifications</span></NavLink>}<div className="side-profile"><div className="avatar">{initials(user.name)}</div>{!collapsed && <div className="profile-copy"><strong>{user.name}</strong><span>{formatRole(user.role)}</span></div>}<button className="icon-button profile-out" onClick={onLogout} aria-label="Sign out" title="Sign out"><LogOut size={16} /></button></div></div></aside><main className="main-area"><header className="topbar"><form className="global-search" role="search" onSubmit={submitSearch}><Search size={15} /><input aria-label="Search devices and employees" placeholder="Search devices, employees, or scans..." value={searchTerm} onChange={event => setSearchTerm(event.target.value)} /><kbd>Enter</kbd></form>{location.pathname === "/" && <button className="wg-date wg-header-date"><CalendarDays size={18}/>Today&nbsp;&nbsp; {new Date().toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})} <ChevronDown size={16}/></button>}<div className="topbar-actions">{user.permissions.includes("DASHBOARD_READ") && <NavLink className="icon-button notification-button" to="/notifications" aria-label="Notifications"><Bell size={17} /><i /></NavLink>}<div className="profile-container" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setProfileOpen(false); }}><button type="button" className="top-user" aria-haspopup="menu" aria-expanded={profileOpen} onClick={() => setProfileOpen(open => !open)}><div className="top-avatar">{initials(user.name)}</div><span>{user.name}</span><ChevronDown size={13} /></button>{profileOpen && <div className="profile-dropdown" role="menu"><div className="profile-dropdown-user"><strong>{user.name}</strong><span>{formatRole(user.role)}</span></div><button type="button" role="menuitem" onClick={() => { setProfileOpen(false); onLogout(); }}><LogOut size={14} />Log out</button></div>}</div></div></header><div className="page-content">{children}</div></main></div>;
}

function Dashboard() {
  const summary = useQuery({ queryKey: ["dashboard-summary"], queryFn: getSummary, refetchInterval: 30_000 });
  const activity = useQuery({ queryKey: ["dashboard-applications"], queryFn: () => getApplicationActivity("", undefined, undefined, { from: new Date(new Date().setHours(0,0,0,0)).toISOString() }), refetchInterval: 30_000 });
  const appTotals = new Map<string, number>();
  for (const row of activity.data?.items ?? []) appTotals.set(row.executableName, (appTotals.get(row.executableName) ?? 0) + row.durationSeconds);
  const usage = [...appTotals].sort((a,b)=>b[1]-a[1]).slice(0,5);
  const maxUsage = Math.max(1,...usage.map(([,seconds])=>seconds));
  const events = summary.data?.recentEvents ?? [];
  const metrics = [{label:"Total Employees",value:summary.data?.employees.total ?? 0,icon:Users,tone:"blue"},{label:"Active Employees",value:summary.data?.employees.active ?? 0,icon:UserRound,tone:"green"},{label:"Idle Employees",value:summary.data?.employees.idle ?? 0,icon:Clock3,tone:"orange"},{label:"Pending Alerts",value:summary.data?.pendingAlerts ?? 0,icon:AlertTriangle,tone:"red"}];
  const formatMinutes = (seconds:number) => `${Math.floor(seconds/3600)}h ${Math.floor(seconds%3600/60)}m`;
  return <div className="workguard-dashboard"><div className="wg-heading"><div><h1>Dashboard</h1><p>Monitor employee activity, device usage and productivity in real time.</p></div><button className="text-button" onClick={()=>{void summary.refetch();void activity.refetch();}}>Refresh</button></div>
    {summary.isError&&<div className="error-panel"><ShieldAlert size={20}/><div><strong>Dashboard data is unavailable</strong><p>{summary.error instanceof Error?summary.error.message:"Unable to load summary."}</p><button className="text-button" onClick={()=>void summary.refetch()}>Try again</button></div></div>}
    <div className="wg-metrics">{metrics.map(({label,value,icon:Icon,tone})=><article className="wg-metric" key={label}><div className={`wg-metric-icon ${tone}`}><Icon size={34}/></div><div><span>{label}</span><strong>{value}</strong></div></article>)}</div>
    <div className="wg-top-grid"><section className="wg-card usage-card"><h2>Application Usage Today (Top 5)</h2><div className="usage-content"><div className="usage-donut"><div><b>{formatMinutes(usage.reduce((sum,row)=>sum+row[1],0))}</b><span>Tracked Usage</span></div></div><div className="usage-list">{usage.map(([name,seconds])=><div className="usage-row" key={name}><span className="usage-logo"><LiveApplicationIcon name={name}/></span><span className="usage-app-name">{name}</span><b>{Math.round(seconds/maxUsage*100)}%</b><strong>{formatMinutes(seconds)}</strong></div>)}{!usage.length&&<p>{activity.isPending?"Loading application activity?":"No application activity recorded today."}</p>}</div></div></section><section className="wg-card productivity-card"><h2>Activity Overview (Last 7 Days)</h2>{(summary.data?.activityByDay??[]).map(day=><div className="device-row" key={day.date}><CalendarDays size={19}/><span>{new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined,{month:"short",day:"numeric"})}</span><b>{formatMinutes(day.activeMinutes*60)} active ? {formatMinutes(day.idleMinutes*60)} idle</b></div>)}{!summary.data?.activityByDay.length&&<p>No activity sessions have been reported yet.</p>}</section></div>
    <div className="wg-middle-grid"><section className="wg-card activity-card"><div className="wg-card-head"><h2>Recent Administrative Events</h2><NavLink to="/audit">View Audit Log <span>?</span></NavLink></div><div className="wg-alerts">{events.map(event=><div className="wg-alert" key={event.id}><i className={event.severity}><Activity size={20}/></i><span><b>{event.label}</b><small>{new Date(event.occurredAt).toLocaleString()}</small></span><em>{event.type}</em></div>)}{!events.length&&<p>No administrative events recorded yet.</p>}</div></section><section className="wg-card alerts-card"><div className="wg-card-head"><h2>Policy & Device Health</h2><NavLink to="/notifications">View Alerts <span>?</span></NavLink></div><div className="device-row"><AlertTriangle className="orange" size={22}/><span>Policy violations (24h)</span><b>{summary.data?.policyViolations??0}</b></div><div className="device-row"><Bell className="red" size={22}/><span>Pending alerts</span><b>{summary.data?.pendingAlerts??0}</b></div><div className="device-row"><Monitor className="green" size={22}/><span>Offline devices</span><b>{summary.data?.devices.offline??0}</b></div></section></div>
    <div className="wg-bottom-grid"><section className="wg-card trend-card"><h2>Department Activity Today</h2>{(summary.data?.departmentActivity??[]).sort((a,b)=>b.activeMinutes-a.activeMinutes).map(row=><div className="device-row" key={row.department}><Users size={20}/><span>{row.department}</span><b>{formatMinutes(row.activeMinutes*60)}</b></div>)}{!summary.data?.departmentActivity.length&&<p>No department activity recorded today.</p>}</section><section className="wg-card breakdown-card"><h2>Average Active Time</h2><div className="breakdown-content"><div className="breakdown-donut"><b>{formatMinutes((summary.data?.averageActiveMinutes??0)*60)}<small>Per Employee</small></b></div></div></section><section className="wg-card device-card"><h2>Device Status</h2>{[["Online",summary.data?.devices.online??0,"green"],["Locked",summary.data?.devices.locked??0,"orange"],["Offline",summary.data?.devices.offline??0,"gray"]].map(([name,value,tone])=><div className="device-row" key={String(name)}><Monitor className={String(tone)} size={22}/><span>{name}</span><b>{value}</b></div>)}</section></div>
  </div>;
}

function EmployeesPage({ user }: { user: SessionUser }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const query = useQuery({ queryKey: ["employees", "all"], queryFn: getAllEmployees });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [departmentDialogOpen, setDepartmentDialogOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRow | null>(null);
  const [formError, setFormError] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [employeePage, setEmployeePage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const departments = useQuery({ queryKey: ["departments"], queryFn: getDepartments });
  const canWriteEmployees = user.permissions.includes("EMPLOYEE_WRITE");
  const canWriteDepartments = user.permissions.includes("DEPARTMENT_WRITE");
  const create = useMutation({ mutationFn: createEmployee, onSuccess: () => { setDialogOpen(false); queryClient.invalidateQueries({ queryKey: ["employees"] }); }, onError: error => setFormError(error instanceof Error ? error.message : "Could not create employee") });
  const update = useMutation({ mutationFn: ({ id, input }: { id: string; input: Parameters<typeof updateEmployee>[1] }) => updateEmployee(id, input), onSuccess: () => { setDialogOpen(false); queryClient.invalidateQueries({ queryKey: ["employees"] }); }, onError: error => setFormError(error instanceof Error ? error.message : "Could not update employee") });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setFormError("");
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    const departmentId = value("departmentId");
    const name = value("name");
    const email = value("email");
    if (editingEmployee) update.mutate({ id: editingEmployee.id, input: {
      name, email,
      employeeNumber: value("employeeNumber") || null,
      externalId: value("externalId") || null,
      designation: value("designation") || null,
      workLocation: value("workLocation") || null,
      departmentId: departmentId || null,
      status: String(form.get("status") ?? "ACTIVE") as "ACTIVE" | "INACTIVE"
    } });
    else if (departmentId) create.mutate({ name, email, employeeNumber: value("employeeNumber") || undefined, externalId: value("externalId") || undefined, designation: value("designation") || undefined, workLocation: value("workLocation") || undefined, departmentId });
    else setFormError("Select a department before adding an employee.");
  }
  function openDialog(employee: EmployeeRow | null) { setEditingEmployee(employee); setFormError(""); setDialogOpen(true); }
  const allEmployees = query.data ?? [];
  const employeePresence = (employee: EmployeeRow) => employee.status !== "ACTIVE" ? "offline" : employee.devices.some(device => device.presence === "ONLINE" && device.employeePresence === "IDLE") ? "idle" : employee.devices.some(device => device.presence === "ONLINE") ? "active" : "offline";
  const activeCount = allEmployees.filter(employee => employeePresence(employee) === "active").length;
  const idleCount = allEmployees.filter(employee => employeePresence(employee) === "idle").length;
  const offlineCount = allEmployees.length - activeCount - idleCount;
  const departmentNames = Array.from(new Set([...allEmployees.map(e=>e.department?.name).filter((name): name is string => Boolean(name)), ...(departments.data?.map(d=>d.name) ?? [])])).sort();
  const filteredEmployees = allEmployees.filter(employee => {
    const departmentMatch = departmentFilter === "all" || employee.department?.name === departmentFilter;
    const searchMatch = !search.trim() || `${employee.name} ${employee.email} ${employee.employeeNumber ?? ""} ${employee.department?.name ?? ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
    return searchMatch && departmentMatch && (statusFilter === "all" || employeePresence(employee) === statusFilter);
  });
  const pageCount = Math.max(1,Math.ceil(filteredEmployees.length/pageSize));
  const currentPage = Math.min(employeePage,pageCount);
  const visibleEmployees = filteredEmployees.slice((currentPage-1)*pageSize,currentPage*pageSize);
  const setFilters = (action: () => void) => { action(); setEmployeePage(1); };
  return <div className="workguard-employees">
    <section className="wg-employee-metrics">{[{label:"Total Employees",value:allEmployees.length,icon:Users,tone:"blue"},{label:"Active",value:activeCount,icon:UserRound,tone:"green"},{label:"Idle",value:idleCount,icon:Clock3,tone:"orange"},{label:"Offline",value:offlineCount,icon:WifiOff,tone:"red"}].map(({label,value,icon:Icon,tone})=><article className={`wg-employee-metric ${tone}`} key={label}><i><Icon size={36}/></i><span><b>{label}</b><strong>{query.isPending ? "–" : value}</strong></span></article>)}</section>
    <section className="wg-employee-toolbar"><label className="wg-employee-search"><Search size={21}/><input aria-label="Search employees" placeholder="Search employees..." maxLength={100} value={search} onChange={event=>{setSearch(event.target.value);setEmployeePage(1);}}/></label><label className="wg-filter"><b>Department</b><select aria-label="Filter by department" value={departmentFilter} onChange={event=>setFilters(()=>setDepartmentFilter(event.target.value))}><option value="all">All Departments</option>{departmentNames.map(name=><option key={name} value={name}>{name}</option>)}</select></label><label className="wg-filter"><b>Status</b><select aria-label="Filter by status" value={statusFilter} onChange={event=>setFilters(()=>setStatusFilter(event.target.value))}><option value="all">All Status</option><option value="active">Active</option><option value="idle">Idle</option><option value="offline">Offline</option></select></label><div className="wg-employee-actions">{canWriteDepartments && <button className="wg-departments-button" aria-expanded={departmentDialogOpen} onClick={()=>setDepartmentDialogOpen(open=>!open)}><Building2 size={17}/>Departments</button>}{canWriteEmployees && <button className="wg-add-employee" disabled={departments.isPending||departments.isError||!departments.data?.length} title={!departments.data?.length?"Add a department first":"Add an employee"} onClick={()=>openDialog(null)}><Plus size={23}/>Add Employee</button>}</div></section>
    {departmentDialogOpen && canWriteDepartments && <DepartmentManagerDialog onClose={()=>setDepartmentDialogOpen(false)} onChanged={()=>{void queryClient.invalidateQueries({queryKey:["employees"]});void queryClient.invalidateQueries({queryKey:["departments"]});}}/>}
    {canWriteEmployees && departments.data?.length===0 && <div className="error-panel"><Building2 size={20}/><div><strong>Add a department before adding employees</strong><p>Set up your organization structure here first, then create employees and assign each one to a department.</p>{canWriteDepartments&&<button className="text-button" onClick={()=>setDepartmentDialogOpen(true)}>Add department</button>}</div></div>}
    {query.isError ? <div className="error-panel"><ShieldAlert size={20}/><div><strong>Employee records are unavailable</strong><p>{query.error.message}</p><button className="text-button" onClick={()=>void query.refetch()}>Try again</button></div></div> : <section className="wg-employee-table-card"><div className="wg-employee-table-wrap"><table className="wg-employee-table"><thead><tr><th>Employee</th><th>Employee ID</th><th>Email</th><th>Department</th><th>Devices</th><th>Status</th><th>Actions</th></tr></thead><tbody>{visibleEmployees.map(employee=>{const status=employeePresence(employee);const label=status==="idle"?"Idle":status==="offline"?"Offline":"Active";return <tr key={employee.id}><td><div className="wg-employee-person"><i>{initials(employee.name)}</i><span><NavLink className="wg-employee-name-link" to={`/employees/${employee.id}/activity`}>{employee.name}</NavLink><small>{employee.designation??"Employee"}</small></span></div></td><td>{employee.employeeNumber??employee.externalId??"—"}</td><td>{employee.email}</td><td>{employee.department?.name??"Unassigned"}</td><td className="wg-device-count">{employee.devices.length}</td><td><em className={`wg-employee-status ${status}`}><i/>{label}</em></td><td><button className="wg-row-action" aria-label={`Edit ${employee.name}`} title="Edit employee" disabled={!canWriteEmployees} onClick={()=>openDialog(employee)}><MoreHorizontal size={21}/></button></td></tr>})}</tbody></table>{query.isPending?<div className="wg-no-employees"><LoaderCircle className="spin" size={18}/> Loading employees...</div>:visibleEmployees.length===0&&<div className="wg-no-employees">{allEmployees.length===0?"No employees yet. Add a department, then add your first employee.":"No employees match these filters."}</div>}</div><footer className="wg-employee-pagination"><span>Showing {filteredEmployees.length?((currentPage-1)*pageSize+1):0} to {Math.min(currentPage*pageSize,filteredEmployees.length)} of {filteredEmployees.length} employees</span><div className="wg-pagination-controls"><label>Rows per page:<select value={pageSize} onChange={event=>{setPageSize(Number(event.target.value));setEmployeePage(1);}}><option>8</option><option>10</option><option>20</option></select></label><button aria-label="Previous page" disabled={currentPage===1} onClick={()=>setEmployeePage(n=>Math.max(1,n-1))}><ChevronLeft size={20}/></button>{Array.from({length:Math.min(3,pageCount)},(_,i)=>i+1).map(page=><button key={page} className={currentPage===page?"current":""} onClick={()=>setEmployeePage(page)}>{page}</button>)}<button aria-label="Next page" disabled={currentPage===pageCount} onClick={()=>setEmployeePage(n=>Math.min(pageCount,n+1))}><ChevronRight size={20}/></button></div></footer></section>}
    {dialogOpen && canWriteEmployees && <EmployeeDialog employee={editingEmployee} onClose={()=>setDialogOpen(false)} onAddDepartment={()=>{setDialogOpen(false);setDepartmentDialogOpen(true);}} onSubmit={submit} busy={create.isPending||update.isPending} error={formError}/>}
  </div>;
}

function BrowserActivityPage({ user }: { user: SessionUser }) {
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const apps = useQuery({ queryKey: ["live-app-activity"], queryFn: () => getApplicationActivity(), refetchInterval: 15_000 });
  const browser = useQuery({ queryKey: ["live-browser-activity"], queryFn: () => getBrowserActivity(), refetchInterval: 15_000 });
  const devices = useQuery({ queryKey: ["live-devices"], queryFn: () => getDevices(), refetchInterval: 15_000 });
  const employees = useQuery({ queryKey: ["live-employees"], queryFn: () => getEmployees(), refetchInterval: 60_000, enabled: user.permissions.includes("EMPLOYEE_READ") });
  const todayStart = new Date();
  todayStart.setHours(0,0,0,0);
  const byDevice = new Map<string, { name:string; email:string; app:string; seconds:number; appAt:string; website:string; webAt:string; device:string }>();
  for (const item of apps.data?.items ?? []) {
    if (new Date(item.startedAt) < todayStart) continue;
    const row = byDevice.get(item.device.name) ?? { name:item.employee?.name ?? "Unassigned", email:item.employee?.email ?? "", app:"No recent application", seconds:0, appAt:item.endedAt, website:"—", webAt:"", device:item.device.name };
    row.seconds += item.durationSeconds;
    if (item.endedAt > row.appAt) { row.app = item.executableName; row.appAt = item.endedAt; }
    if (item.employee) { row.name = item.employee.name; row.email = item.employee.email; }
    byDevice.set(item.device.name,row);
  }
  for (const item of browser.data?.items ?? []) {
    if (new Date(item.startedAt) < todayStart) continue;
    const row = byDevice.get(item.device.name) ?? { name:item.employee?.name ?? "Unassigned", email:item.employee?.email ?? "", app:item.browser === "CHROME" ? "Google Chrome" : "Microsoft Edge", seconds:0, appAt:item.endedAt, website:"—", webAt:"", device:item.device.name };
    if (item.endedAt >= row.webAt) { row.website = item.domain; row.webAt = item.endedAt; if (row.app === "No recent application") row.app = item.browser === "CHROME" ? "Google Chrome" : "Microsoft Edge"; }
    if (item.employee) { row.name = item.employee.name; row.email = item.employee.email; }
    byDevice.set(item.device.name,row);
  }
  const actualRows = [...byDevice.values()].map(row => {
    const employee = employees.data?.items.find(item => item.email === row.email);
    const device = devices.data?.items.find(item => item.name === row.device);
    const minutes = Math.floor(row.seconds / 60);
    const lastAt = [row.appAt,row.webAt].filter(Boolean).sort().at(-1) ?? row.appAt;
    const elapsed = Math.max(0,Math.floor((Date.now()-new Date(lastAt).getTime())/60_000));
    const rowStatus = device?.revokedAt || (device && device.presence !== "ONLINE") || elapsed >= 10 ? "offline" : device?.employeePresence === "IDLE" || elapsed >= 5 ? "idle" : "active";
    return { name:row.name, number:employee?.employeeNumber??employee?.externalId??"", department:employee?.department?.name??"Unassigned", application:row.app, duration:minutes>=60?`${Math.floor(minutes/60)}h ${minutes%60}m`:`${minutes}m`, website:row.website, last:elapsed<1?"Just now":`${elapsed} min ago`, status:rowStatus };
  }).sort((a,b)=>a.name.localeCompare(b.name));
  const allRows = actualRows;
  const filteredRows = allRows.filter(row => (department === "all" || row.department === department) && (status === "all" || row.status === status) && (!search || `${row.name} ${row.number} ${row.department} ${row.application} ${row.website}`.toLowerCase().includes(search.toLowerCase())));
  const pageCount = Math.max(1,Math.ceil(filteredRows.length/pageSize));
  const currentPage = Math.min(page,pageCount);
  const visibleRows = filteredRows.slice((currentPage-1)*pageSize,currentPage*pageSize);
  const departments = [...new Set(allRows.map(row=>row.department))].sort();
  const onlineCount = devices.data?.items.filter(device=>!device.revokedAt&&device.presence==="ONLINE").length ?? 0;
  const activeCount = allRows.filter(row=>row.status==="active").length;
  const idleCount = allRows.filter(row=>row.status==="idle").length;
  const offlineCount = allRows.filter(row=>row.status==="offline").length;
  const refetch = () => { void Promise.all([apps.refetch(),browser.refetch(),devices.refetch()]); };
  const isRefreshing = apps.isFetching || browser.isFetching || devices.isFetching;
  const refreshedAt = new Date(Math.max(apps.dataUpdatedAt,browser.dataUpdatedAt,devices.dataUpdatedAt) || Date.now());
  return <div className="workguard-live-activity">
    <header className="wg-live-heading"><div><h1>Live Activity</h1><p>Real-time employee activity, current applications and work status.</p></div></header>
    <section className="wg-live-metrics">{[{label:"Active Employees",value:activeCount,icon:Users,tone:"blue"},{label:"Idle Employees",value:idleCount,icon:Clock3,tone:"orange"},{label:"Offline Employees",value:offlineCount,icon:WifiOff,tone:"red"},{label:"Total Online Devices",value:onlineCount,icon:Monitor,tone:"green"}].map(({label,value,icon:Icon,tone})=><article className={`wg-live-metric ${tone}`} key={label}><i><Icon size={36}/></i><span><b>{label}</b><strong>{value}</strong></span></article>)}</section>
    <section className="wg-live-toolbar"><label className="wg-live-search"><Search size={21}/><input aria-label="Search employee activity" placeholder="Search employee..." value={search} onChange={event=>{setSearch(event.target.value);setPage(1);}}/></label><label className="wg-live-filter"><b>Department</b><select value={department} onChange={event=>{setDepartment(event.target.value);setPage(1);}}><option value="all">All Departments</option>{departments.map(name=><option key={name}>{name}</option>)}</select></label><label className="wg-live-filter"><b>Status</b><select value={status} onChange={event=>{setStatus(event.target.value);setPage(1);}}><option value="all">All Status</option><option value="active">Active</option><option value="idle">Idle</option><option value="offline">Offline</option></select></label><div className="wg-live-refresh"><i/>{isRefreshing?"Refreshing…":`Last Refreshed: ${refreshedAt.toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}, ${refreshedAt.toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit"})}`}<button onClick={refetch} aria-label="Refresh live activity" title="Refresh"><LoaderCircle className={isRefreshing?"spin":""} size={21}/></button></div></section>
    <section className="wg-live-table-card"><div className="wg-live-table-wrap"><table className="wg-live-table"><thead><tr><th>Employee</th><th>Current Application</th><th>App Usage (Today)</th><th>Website / Document</th><th>Last Activity</th><th>Status</th><th>Actions</th></tr></thead><tbody>{visibleRows.map((row,index)=><tr key={`${row.name}-${index}`}><td><div className="wg-live-person"><i>{initials(row.name)}</i><span><b>{row.name}</b><small>{row.number}{row.department?` · ${row.department}`:""}</small></span></div></td><td><span className="wg-live-app-icon"><LiveApplicationIcon name={row.application}/></span>{row.application}</td><td>{row.duration}</td><td><span className="wg-live-site-icon"><WebsiteLogo domain={row.website}/></span>{row.website}</td><td>{row.last}</td><td><em className={`wg-live-status ${row.status}`}><i/>{row.status==="idle"?"Idle (6 min)":row.status[0].toUpperCase()+row.status.slice(1)}</em></td><td><button className="wg-live-action" aria-label={`More activity for ${row.name}`} title="More options"><MoreHorizontal size={22}/></button></td></tr>)}</tbody></table>{!visibleRows.length&&<div className="wg-live-empty">No activity matches these filters.</div>}</div></section>
    <footer className="wg-live-pagination"><span>Showing {filteredRows.length?(currentPage-1)*pageSize+1:0} to {Math.min(currentPage*pageSize,filteredRows.length)} of {filteredRows.length} employees</span><div><label>Rows per page:<select value={pageSize} onChange={event=>{setPageSize(Number(event.target.value));setPage(1);}}><option>8</option><option>10</option><option>20</option></select></label><button aria-label="Previous page" disabled={currentPage===1} onClick={()=>setPage(value=>Math.max(1,value-1))}><ChevronLeft size={20}/></button>{Array.from({length:Math.min(3,pageCount)},(_,index)=>index+1).map(value=><button key={value} className={currentPage===value?"current":""} onClick={()=>setPage(value)}>{value}</button>)}<button aria-label="Next page" disabled={currentPage===pageCount} onClick={()=>setPage(value=>Math.min(pageCount,value+1))}><ChevronRight size={20}/></button></div></footer>
  </div>;
}

function ScreenshotsPage() { return <ScreenshotGalleryPage />; }

function AuditLogPage() {
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const cursor = cursorStack.at(-1);
  const from = fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined;
  const to = toDate ? new Date(new Date(`${toDate}T00:00:00.000Z`).getTime() + 86_400_000).toISOString() : undefined;
  const query = useQuery({ queryKey: ["audit-logs", search, from, to, cursor], queryFn: () => getAuditLogs(search, from, to, cursor) });
  return <><div className="page-heading"><div><div className="eyebrow">SECURITY & GOVERNANCE</div><h1>Audit logs</h1><p className="muted">Tenant-scoped administrative changes, policy updates, and device actions.</p></div><div className="audit-filters"><label className="employee-search"><Search size={15} /><input aria-label="Search audit events" placeholder="Search actions, people, targets" maxLength={120} value={search} onChange={event => { setSearch(event.target.value); setCursorStack([]); }} /></label><label>From<input type="date" value={fromDate} onChange={event => { setFromDate(event.target.value); setCursorStack([]); }} /></label><label>To<input type="date" value={toDate} onChange={event => { setToDate(event.target.value); setCursorStack([]); }} /></label></div></div>{query.isPending ? <div className="page-loading"><LoaderCircle className="spin" />Loading audit eventsâ€¦</div> : query.isError ? <div className="error-panel"><ShieldAlert size={20} /><div><strong>Audit log is unavailable</strong><p>{query.error.message}</p><button className="text-button" onClick={() => void query.refetch()}>Try again</button></div></div> : !query.data.items.length ? <div className="panel"><EmptyState icon={Command} title={search || fromDate || toDate ? "No matching audit events" : "No administrator events yet"} detail="Administrative changes appear here after they are recorded by the server." /></div> : <div className="panel table-panel"><table className="audit-table"><thead><tr><th>WHEN</th><th>ACTOR</th><th>ACTION</th><th>TARGET</th><th>DETAILS</th></tr></thead><tbody>{query.data.items.map(item => <tr key={item.id}><td>{new Date(item.occurredAt).toLocaleString()}</td><td>{item.actor ? <div className="employee-compact"><strong>{item.actor.name}</strong><span>{item.actor.email}</span></div> : "System / enrolled device"}</td><td><strong className="audit-action">{item.action}</strong></td><td>{item.targetType ? <span>{item.targetType}{item.targetId ? ` Â· ${item.targetId}` : ""}</span> : "â€”"}</td><td>{item.metadata ? <details className="audit-details"><summary>View details</summary><pre>{JSON.stringify(item.metadata, null, 2)}</pre></details> : "â€”"}</td></tr>)}</tbody></table><div className="table-pagination"><span>Audit events Â· newest first</span><div><button className="secondary-button" disabled={!cursorStack.length || query.isFetching} onClick={() => setCursorStack(stack => stack.slice(0, -1))}>Previous</button><button className="secondary-button" disabled={!query.data.nextCursor || query.isFetching} onClick={() => query.data.nextCursor && setCursorStack(stack => [...stack, query.data.nextCursor!])}>Next</button></div></div></div>}</>;
}

function NotificationsPage() { return <AlertsDashboard />; }

function ReportsPage({user}:{user:SessionUser}) {
  return <ReportsDashboard user={user} />;
}

function PoliciesPage({ user }: { user: SessionUser }) {
  const client = useQueryClient();
  const policies = useQuery({ queryKey: ["policies"], queryFn: getPolicies });
  const departments = useQuery({ queryKey: ["departments"], queryFn: getDepartments });
  const employees = useQuery({ queryKey: ["employees", "", undefined], queryFn: () => getEmployees() });
  const devices = useQuery({ queryKey: ["devices", "", undefined], queryFn: () => getDevices() });
  const [error, setError] = useState("");
  const [scope, setScope] = useState<CreatePolicyInput["scope"]>("ORGANIZATION");
  const create = useMutation({ mutationFn: createPolicy, onSuccess: () => { setError(""); client.invalidateQueries({ queryKey: ["policies"] }); }, onError: issue => setError(issue instanceof Error ? issue.message : "Policy could not be created") });
  const toggle = useMutation({ mutationFn: ({ id, active }: { id: string; active: boolean }) => updatePolicy(id, { active }), onSuccess: () => client.invalidateQueries({ queryKey: ["policies"] }) });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const form = new FormData(event.currentTarget);
    const targetId = String(form.get("targetId") ?? "");
    const input: CreatePolicyInput = {
      name: String(form.get("name") ?? "").trim(), scope, active: true,
      ...(scope === "DEPARTMENT" ? { departmentId: targetId } : {}),
      ...(scope === "EMPLOYEE" ? { employeeId: targetId } : {}),
      ...(scope === "DEVICE" ? { deviceId: targetId } : {}),
      idleThresholdSeconds: Number(form.get("idleThresholdSeconds")), warningSeconds: Number(form.get("warningSeconds")), autoLock: form.get("autoLock") === "on", captureScreenshots: form.get("captureScreenshots") === "on", screenshotIntervalSeconds: (Number(form.get("screenshotIntervalMinutes") || 10) * 60),
      websiteAllowlist: splitList(form.get("websiteAllowlist")), websiteBlocklist: splitList(form.get("websiteBlocklist")),
      applicationAllowlist: splitList(form.get("applicationAllowlist")), applicationBlocklist: splitList(form.get("applicationBlocklist")), workingHours: getWorkingHours(form)
    };
    create.mutate(input);
    if (!create.isError) event.currentTarget.reset();
  }
  if (!["SUPER_ADMIN", "ORG_ADMIN", "IT_ADMIN"].includes(user.role)) return <div className="error-panel"><ShieldAlert size={20} /><div><strong>Policy management access required</strong><p>Your account does not have a policy management role.</p></div></div>;
  const options = scope === "DEPARTMENT" ? departments.data?.map(item => ({ id: item.id, label: item.name })) : scope === "EMPLOYEE" ? employees.data?.items.map(item => ({ id: item.id, label: `${item.name} Ã‚Â· ${item.email}` })) : scope === "DEVICE" ? devices.data?.items.map(item => ({ id: item.id, label: item.name })) : [];
  return <><WorkspaceSubnav links={[{ label: "Device policies", to: "/device-policies" }, { label: "Website rules", to: "/website-policies" }, { label: "Application rules", to: "/app-policies" }, { label: "Idle management", to: "/idle" }]} /><div className="page-heading"><div><div className="eyebrow">ENDPOINT MANAGEMENT</div><h1>Device policies</h1><p className="muted">Assignments resolve by device, employee, department, then organization. More specific active policies take precedence.</p></div></div><div className="policy-layout"><section className="panel policy-form-card"><div className="panel-heading"><div><h2>Create policy</h2><p>Managed browsers enforce website rules. The Windows agent warns and asks a restricted foreground app to close; this does not prevent relaunch.</p></div></div><form className="policy-form" onSubmit={submit}><label>Policy name<input name="name" required minLength={2} maxLength={100} placeholder="Standard workstation" /></label><div className="form-two"><label>Assignment scope<select value={scope} onChange={event => setScope(event.target.value as CreatePolicyInput["scope"])}><option value="ORGANIZATION">Organization</option><option value="DEPARTMENT">Department</option><option value="EMPLOYEE">Employee</option><option value="DEVICE">Device</option></select></label>{scope !== "ORGANIZATION" && <label>Assign to<select name="targetId" required defaultValue=""><option value="">Choose target</option>{options?.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>}</div><div className="form-two"><label>Idle lock threshold (seconds)<input name="idleThresholdSeconds" type="number" min="60" max="3600" defaultValue="300" required /></label><label>Warning before lock (seconds)<input name="warningSeconds" type="number" min="0" max="600" defaultValue="30" required /></label></div><label className="policy-check"><input name="autoLock" type="checkbox" />Lock workstation 300 seconds after inactivity by default</label><label className="policy-check"><input name="captureScreenshots" type="checkbox" />Enable periodic screenshots for assigned devices</label><label>Screenshot interval (minutes)<input name="screenshotIntervalMinutes" type="number" min="5" max="60" step="1" defaultValue="10" required /><small>Windows devices capture only when enabled by this policy.</small></label><label>Website allowlist <small>Comma separated hostnames</small><textarea name="websiteAllowlist" rows={2} placeholder="intranet.example.com, docs.example.com" /></label><label>Website blocklist <small>Comma separated hostnames</small><textarea name="websiteBlocklist" rows={2} placeholder="example.invalid" /></label><label>Application allowlist <small>Only these executable names are permitted by the agent</small><textarea name="applicationAllowlist" rows={2} placeholder="app.exe, company-tool.exe" /></label><label>Application blocklist <small>Comma separated executable names; matching foreground apps are asked to close</small><textarea name="applicationBlocklist" rows={2} placeholder="blocked-app.exe" /></label><WorkingHoursFields />{error && <div className="inline-error"><X size={15} />{error}</div>}<div className="modal-actions"><button className="primary-button" disabled={create.isPending}>{create.isPending ? <LoaderCircle className="spin" size={15} /> : <Plus size={14} />}Create policy</button></div></form></section><section className="policy-list">{policies.isPending ? <div className="page-loading"><LoaderCircle className="spin" />Loading policies</div> : policies.isError ? <div className="error-panel"><ShieldAlert size={18} /><div><strong>Policy records are unavailable</strong><p>{policies.error.message}</p><button className="text-button" onClick={() => void policies.refetch()}>Try again</button></div></div> : !policies.data.length ? <div className="panel"><EmptyState icon={Shield} title="No policies created" detail="Create an organization, department, employee, or device policy to begin." /></div> : policies.data.map(policy => <PolicyCard key={policy.id} policy={policy} busy={toggle.isPending} onToggle={() => toggle.mutate({ id: policy.id, active: !policy.active })} />)}</section></div><footer className="privacy-note"><Shield size={15} /><span>Policies are versioned and audited. Device sync selects the most specific active assignment. Temporary device exceptions expire within seven days and are auditable.</span></footer></>;
}

function PolicyCard({ policy, busy, onToggle }: { policy: PolicyRow; busy: boolean; onToggle: () => void }) {
  const client = useQueryClient();
  const [showHistory, setShowHistory] = useState(false);
  const [editing, setEditing] = useState(false);
  const history = useQuery({ queryKey: ["policy-versions", policy.id], queryFn: () => getPolicyVersions(policy.id), enabled: showHistory });
  const rollback = useMutation({ mutationFn: (version: number) => rollbackPolicy(policy.id, version), onSuccess: () => { client.invalidateQueries({ queryKey: ["policies"] }); client.invalidateQueries({ queryKey: ["policy-versions", policy.id] }); } });
  const update = useMutation({ mutationFn: (input: Parameters<typeof updatePolicy>[1]) => updatePolicy(policy.id, input), onSuccess: () => { setEditing(false); client.invalidateQueries({ queryKey: ["policies"] }); client.invalidateQueries({ queryKey: ["policy-versions", policy.id] }); } });
  const assigned = policy.scope === "DEPARTMENT" ? policy.department?.name : policy.scope === "EMPLOYEE" ? policy.employee?.name : policy.scope === "DEVICE" ? policy.device?.name : "All organization devices";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    update.mutate({ idleThresholdSeconds: Number(values.get("idleThresholdSeconds")), warningSeconds: Number(values.get("warningSeconds")), autoLock: values.get("autoLock") === "on", captureScreenshots: values.get("captureScreenshots") === "on", screenshotIntervalSeconds: (Number(values.get("screenshotIntervalMinutes") || 10) * 60), websiteAllowlist: splitList(values.get("websiteAllowlist")), websiteBlocklist: splitList(values.get("websiteBlocklist")), applicationAllowlist: splitList(values.get("applicationAllowlist")), applicationBlocklist: splitList(values.get("applicationBlocklist")), workingHours: getWorkingHours(values) });
  }
  return <article className="panel policy-card"><div className="policy-card-top"><div><div className="eyebrow">{formatRole(policy.scope)} Ã‚Â· VERSION {policy.version}</div><h2>{policy.name}</h2><p>{assigned ?? "Target unavailable"}</p></div><span className={`pill ${policy.active ? "success-pill" : "neutral-pill"}`}>{policy.active ? "active" : "inactive"}</span></div><div className="policy-card-details"><span><Clock3 size={13} />Idle {policy.idleThresholdSeconds}s Ã‚Â· warning {policy.warningSeconds}s</span><span><Globe2 size={13} />{policy.websiteAllowlist.length} allowed / {policy.websiteBlocklist.length} blocked domains</span><span><AppWindow size={13} />{policy.applicationAllowlist.length} allowed / {policy.applicationBlocklist.length} blocked apps</span><span><LockKeyhole size={13} />Auto lock {policy.autoLock ? "enabled" : "disabled"}</span><span><Clock3 size={13} />Screenshots {policy.captureScreenshots ? `every ${policy.screenshotIntervalSeconds / 60} min` : "disabled"}</span></div><div className="permission-actions"><button className="secondary-button" onClick={() => setEditing(value => !value)}>{editing ? "Cancel edit" : "Edit settings"}</button><button className="secondary-button" onClick={() => setShowHistory(value => !value)}>{showHistory ? "Hide history" : "Version history"}</button><button className="secondary-button" disabled={busy} onClick={onToggle}>{policy.active ? "Deactivate" : "Activate"}</button></div>{editing && <form className="policy-edit-form" onSubmit={submit}><div className="form-two"><label>Idle lock threshold (seconds)<input name="idleThresholdSeconds" type="number" min="60" max="3600" defaultValue={policy.idleThresholdSeconds} required /></label><label>Warning before lock (seconds)<input name="warningSeconds" type="number" min="0" max="600" defaultValue={policy.warningSeconds} required /></label></div><label className="policy-check"><input name="autoLock" type="checkbox" defaultChecked={policy.autoLock} />Lock workstation after idle threshold</label><label className="policy-check"><input name="captureScreenshots" type="checkbox" defaultChecked={policy.captureScreenshots} />Enable periodic screenshots</label><label>Screenshot interval (minutes)<input name="screenshotIntervalMinutes" type="number" min="5" max="60" step="1" defaultValue={policy.screenshotIntervalSeconds / 60} required /></label><label>Website allowlist<textarea name="websiteAllowlist" rows={2} defaultValue={policy.websiteAllowlist.join(", ")} /></label><label>Website blocklist<textarea name="websiteBlocklist" rows={2} defaultValue={policy.websiteBlocklist.join(", ")} /></label><label>Application allowlist<textarea name="applicationAllowlist" rows={2} defaultValue={policy.applicationAllowlist.join(", ")} /></label><label>Application blocklist<textarea name="applicationBlocklist" rows={2} defaultValue={policy.applicationBlocklist.join(", ")} /></label><WorkingHoursFields value={policy.workingHours} />{update.isError && <div className="inline-error">{update.error.message}</div>}<button className="primary-button" disabled={update.isPending}>{update.isPending ? "SavingÃ¢â‚¬Â¦" : "Save new version"}</button></form>}{showHistory && <div className="policy-history">{history.isPending ? <span>Loading policy historyÃ¢â‚¬Â¦</span> : history.isError ? <span className="inline-error">{history.error.message}</span> : history.data.map(revision => <div key={revision.version}><span><strong>Version {revision.version}</strong> Ã‚Â· {new Date(revision.createdAt).toLocaleString()}{revision.version === policy.version ? " Ã‚Â· current" : ""}</span>{revision.version !== policy.version && <button className="text-button" disabled={rollback.isPending} onClick={() => { if (window.confirm(`Restore version ${revision.version}? This creates a new current version and is audited.`)) rollback.mutate(revision.version); }}>Restore</button>}</div>)}{rollback.isError && <p className="inline-error">{rollback.error.message}</p>}{rollback.isSuccess && <p className="permission-saved">Restored as a new version.</p>}</div>}</article>;
}

function splitList(value: FormDataEntryValue | null): string[] { return String(value ?? "").split(",").map(item => item.trim()).filter(Boolean); }
function getWorkingHours(form: FormData): CreatePolicyInput["workingHours"] {
  if (form.get("workingHoursEnabled") !== "on") return null;
  return { days: form.getAll("workingDays").map(Number), start: String(form.get("workingStart") ?? ""), end: String(form.get("workingEnd") ?? ""), timezone: String(form.get("workingTimezone") ?? "UTC") };
}

function WorkingHoursFields({ value }: { value?: CreatePolicyInput["workingHours"] }) {
  const [enabled, setEnabled] = useState(Boolean(value));
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const days = value?.days ?? [1, 2, 3, 4, 5];
  return <div className="work-hours-fields"><label className="policy-check"><input name="workingHoursEnabled" type="checkbox" defaultChecked={enabled} onChange={event => setEnabled(event.target.checked)} />Apply browser restrictions during working hours</label>{enabled && <><div className="workday-options">{weekdays.map((day, index) => <label key={day}><input name="workingDays" type="checkbox" value={index} defaultChecked={days.includes(index)} />{day.slice(0, 3)}</label>)}</div><div className="form-two"><label>Start time<input name="workingStart" type="time" defaultValue={value?.start ?? "09:00"} required /></label><label>End time<input name="workingEnd" type="time" defaultValue={value?.end ?? "17:00"} required /></label></div><label>Timezone<input name="workingTimezone" maxLength={80} defaultValue={value?.timezone ?? "UTC"} required placeholder="Asia/Kolkata" /></label></>}</div>;
}

function PolicyOverviewPage() {
  const navigate = useNavigate();
  const policies = useQuery({ queryKey: ["policies"], queryFn: getPolicies });
  const [search, setSearch] = useState("");
  const [type, setType] = useState("All Types");
  const [status, setStatus] = useState("All Statuses");
  const [department, setDepartment] = useState("All Departments");
  const classify = (policy: PolicyRow) => policy.websiteAllowlist.length || policy.websiteBlocklist.length ? "Website" : policy.applicationAllowlist.length || policy.applicationBlocklist.length ? "Application" : "Device Usage";
  const departmentName = (policy: PolicyRow) => policy.scope === "DEPARTMENT" ? policy.department?.name ?? "Department" : policy.scope === "EMPLOYEE" ? policy.employee?.name ?? "Employee" : policy.scope === "DEVICE" ? policy.device?.name ?? "Device" : "All Employees";
  const allPolicies = policies.data ?? [];
  const departments = [...new Set(allPolicies.filter(policy => policy.scope === "DEPARTMENT").map(policy => policy.department?.name).filter((name): name is string => Boolean(name)))];
  const visible = allPolicies.filter(policy => {
    const query = search.trim().toLowerCase();
    return (!query || `${policy.name} ${departmentName(policy)} ${classify(policy)}`.toLowerCase().includes(query))
      && (type === "All Types" || classify(policy) === type)
      && (status === "All Statuses" || (status === "Active" ? policy.active : !policy.active))
      && (department === "All Departments" || departmentName(policy) === department);
  });
  const iconFor = (policy: PolicyRow) => classify(policy) === "Website" ? Globe2 : classify(policy) === "Application" ? AppWindow : Monitor;
  const description = (policy: PolicyRow) => {
    if (classify(policy) === "Website") return `Website access rules · ${policy.websiteBlocklist.length} blocked, ${policy.websiteAllowlist.length} allowed.`;
    if (classify(policy) === "Application") return `Application controls · ${policy.applicationBlocklist.length} blocked, ${policy.applicationAllowlist.length} allowed.`;
    return policy.autoLock ? `Lock the screen after ${Math.round(policy.idleThresholdSeconds / 60)} minutes of inactivity.` : `Device monitoring and activity settings for ${departmentName(policy).toLowerCase()}.`;
  };
  return <main className="workguard-policies">
    <header className="wgp-heading"><h1>Policies</h1><p>Create and manage usage policies to control device, application and internet access.</p></header>
    <section className="wgp-stats">{[
      { label: "Total Policies", value: allPolicies.length, tone: "blue", icon: Layers3 },
      { label: "Active Policies", value: allPolicies.filter(policy => policy.active).length, tone: "green", icon: CheckCircle2 },
      { label: "Paused Policies", value: allPolicies.filter(policy => !policy.active).length, tone: "orange", icon: PauseCircle },
      { label: "Archived Policies", value: 0, tone: "red", icon: Trash2 }
    ].map(({ label, value, tone, icon: Icon }) => <article className={`wgp-stat ${tone}`} key={label}><i><Icon size={30}/></i><span><b>{label}</b><strong>{value}</strong></span></article>)}<button className="wgp-create" onClick={() => navigate("/website-policies")}><Plus size={19}/>Create Policy</button></section>
    <section className="wgp-filters"><label className="wgp-search"><Search size={20}/><input aria-label="Search policies" placeholder="Search policies..." value={search} onChange={event => setSearch(event.target.value)}/></label><label><b>Policy Type</b><select value={type} onChange={event => setType(event.target.value)}><option>All Types</option><option>Device Usage</option><option>Application</option><option>Website</option></select></label><label><b>Status</b><select value={status} onChange={event => setStatus(event.target.value)}><option>All Statuses</option><option>Active</option><option>Paused</option></select></label><label><b>Applied To</b><select value={department} onChange={event => setDepartment(event.target.value)}><option>All Departments</option>{departments.map(name => <option key={name}>{name}</option>)}</select></label></section>
    {policies.isError && <div className="wgp-error">Policies could not be loaded: {policies.error.message}</div>}
    <section className="wgp-table-card"><div className="wgp-table-scroll"><table><thead><tr><th>Policy Name</th><th>Policy Type</th><th>Description</th><th>Applied To</th><th>Status</th><th>Last Updated</th><th>Actions</th></tr></thead><tbody>{visible.map(policy => { const Icon = iconFor(policy); return <tr key={policy.id}><td><strong className="wgp-name"><Icon size={21}/>{policy.name}</strong></td><td><span className={`wgp-type ${classify(policy).toLowerCase().replace(" ", "-")}`}>{classify(policy)}</span></td><td>{description(policy)}</td><td>{departmentName(policy)}</td><td><span className={`wgp-status ${policy.active ? "active" : "paused"}`}><i/>{policy.active ? "Active" : "Paused"}</span></td><td>{new Date(policy.updatedAt).toLocaleString("en-US",{month:"short",day:"numeric",year:"numeric",hour:"2-digit",minute:"2-digit"})}</td><td><button className="wgp-action" aria-label={`Manage ${policy.name}`} onClick={() => navigate("/website-policies")}><MoreHorizontal size={20}/></button></td></tr>; })}</tbody></table>{policies.isPending && <div className="wgp-loading"><LoaderCircle className="spin"/>Loading policies…</div>}{!policies.isPending && !policies.isError && visible.length === 0 && <div className="wgp-empty">{allPolicies.length ? "No policies match these filters." : "No policies created yet. Use Create Policy to add your first policy."}</div>}</div></section>
  </main>;
}

type GeneralSettings = { organization: string; timezone: string; start: string; end: string; idle: string; screenshots: boolean; monitoring: boolean; dailyReports: boolean };
const settingsSections = [
  { name: "General", icon: Settings }, { name: "Notifications", icon: BellRing }, { name: "Security", icon: Shield },
  { name: "User & Roles", icon: Users }, { name: "Integrations", icon: Network }, { name: "Data & Storage", icon: Database },
  { name: "Backup & Maintenance", icon: HardDrive }, { name: "About", icon: InfoIcon }
];
function SettingsPage({ user }: { user: SessionUser }) {
  const defaults: GeneralSettings = { organization: user.organization, timezone: "Asia/Kolkata", start: "09:00", end: "18:00", idle: "5", screenshots: true, monitoring: true, dailyReports: true };
  const [section, setSection] = useState("General");
  const [settings, setSettings] = useState<GeneralSettings>(() => {
    try { const saved = localStorage.getItem("workguard-general-settings"); return saved ? { ...defaults, ...JSON.parse(saved) as Partial<GeneralSettings> } : defaults; } catch { return defaults; }
  });
  const [saved, setSaved] = useState(false);
  function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); try { localStorage.setItem("workguard-general-settings", JSON.stringify(settings)); setSaved(true); } catch { setSaved(false); } }
  function discard() { setSettings(defaults); setSaved(false); }
  const patch = <K extends keyof GeneralSettings>(key: K, value: GeneralSettings[K]) => { setSettings(current => ({ ...current, [key]: value })); setSaved(false); };
  return <main className="workguard-settings">
    <header className="wgs-heading"><h1>Settings</h1><p>Configure system preferences, security, notifications and integrations.</p></header>
    <div className="wgs-layout"><nav className="wgs-nav" aria-label="Settings sections">{settingsSections.map(({ name, icon: Icon }) => <button key={name} className={section === name ? "active" : ""} onClick={() => setSection(name)}><Icon size={20}/>{name}</button>)}</nav>
      {section === "User & Roles" ? <section className="wgs-role-content"><RolePermissionsContent user={user}/></section> : section === "General" ? <form className="wgs-panel" onSubmit={save}><header><h2>General Settings</h2><p>Manage organization details and default system preferences.</p></header><div className="wgs-form-grid"><label>Organization Name<input value={settings.organization} onChange={event => patch("organization",event.target.value)} maxLength={120}/></label><label>Time Zone<select value={settings.timezone} onChange={event => patch("timezone",event.target.value)}><option value="Asia/Kolkata">(GMT+05:30) India Standard Time</option><option value="UTC">(GMT+00:00) Coordinated Universal Time</option><option value="America/Los_Angeles">(GMT-08:00) Pacific Time</option><option value="Europe/London">(GMT+00:00) London</option></select></label><label>Default Work Hours<span className="wgs-hours"><span><input aria-label="Work start time" type="time" value={settings.start} onChange={event => patch("start",event.target.value)}/><Clock size={16}/></span><em>to</em><span><input aria-label="Work end time" type="time" value={settings.end} onChange={event => patch("end",event.target.value)}/><Clock size={16}/></span></span></label><label>Idle Timeout<select value={settings.idle} onChange={event => patch("idle",event.target.value)}><option value="5">5 Minutes</option><option value="10">10 Minutes</option><option value="15">15 Minutes</option><option value="30">30 Minutes</option></select></label></div><div className="wgs-switches">{[{key:"screenshots" as const,label:"Automatically capture screenshots"},{key:"monitoring" as const,label:"Enable real-time activity monitoring"},{key:"dailyReports" as const,label:"Send daily activity reports to admins"}].map(item=><label key={item.key}><span>{item.label}</span><input type="checkbox" checked={settings[item.key]} onChange={event => patch(item.key,event.target.checked)}/><i/></label>)}</div><footer>{saved && <span className="wgs-saved">Changes saved on this browser.</span>}<button type="button" className="wgs-discard" onClick={discard}>Discard</button><button className="wgs-save"><Save size={16}/>Save Changes</button></footer></form> : <section className="wgs-panel wgs-placeholder"><header><h2>{section}</h2><p>Manage your organization’s {section.toLowerCase()} preferences.</p></header><p>These options are not configured yet.</p>{section === "About" && <small>ProdLens | See How Teams Work</small>}</section>}
    </div>
  </main>;
}

const permissionLabels: Record<Permission, string> = {
  DASHBOARD_READ: "View organization dashboard",
  EMPLOYEE_READ: "View employees",
  EMPLOYEE_WRITE: "Create and edit employees",
  DEPARTMENT_READ: "View departments",
  DEPARTMENT_WRITE: "Manage departments",
  DEVICE_READ: "View managed devices",
  DEVICE_ENROLL: "Enroll devices",
  DEVICE_REVOKE: "Revoke device credentials",
  BROWSER_ACTIVITY_READ: "View browser domain activity",
  APPLICATION_ACTIVITY_READ: "View application usage",
  POLICY_MANAGE: "Manage endpoint policies",
  AUDIT_LOG_READ: "View administrator audit logs",
  REPORT_READ: "View activity reports",
  DEVICE_COMMAND: "Send authorized remote workstation locks",
  ROLE_PERMISSION_MANAGE: "Manage role permissions (organization admins only)"
};

function RolePermissionsContent({ user }: { user: SessionUser }) {
  const query = useQuery({ queryKey: ["role-permissions"], queryFn: getRolePermissions, enabled: ["SUPER_ADMIN", "ORG_ADMIN"].includes(user.role) });
  if (!["SUPER_ADMIN", "ORG_ADMIN"].includes(user.role)) return <div className="error-panel"><ShieldAlert size={20} /><div><strong>Permission administration is restricted</strong><p>Only organization administrators can edit tenant role permissions.</p></div></div>;
  return <><WorkspaceSubnav links={[{ label: "Role permissions", to: "/settings" }, { label: "Audit logs", to: "/audit" }]} /><div className="page-heading"><div><div className="eyebrow">ACCESS CONTROL</div><h1>Role permissions</h1><p className="muted">Configure access within {user.organization}. Organization and platform administrator access stays protected.</p></div></div>{query.isPending ? <div className="page-loading"><LoaderCircle className="spin" />Loading role permissionsÃ¢â‚¬Â¦</div> : query.isError ? <div className="error-panel"><ShieldAlert size={20} /><div><strong>Permission settings are unavailable</strong><p>{query.error.message}</p><button className="text-button" onClick={() => void query.refetch()}>Try again</button></div></div> : <div className="permission-grid">{query.data.items.map(item => <PermissionRoleEditor key={`${item.role}-${item.permissions.join("|")}`} config={item} available={item.availablePermissions} />)}</div>}<footer className="privacy-note"><Shield size={15} /><span>Every API route checks its permission on the server. Changes are organization-scoped and recorded in the audit log. Department managers can only receive department-scoped read permissions. Administrators retain the permissions needed to restore access.</span></footer></>;
}

function PermissionRoleEditor({ config, available }: { config: RolePermissionConfig["items"][number]; available: Permission[] }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Permission[]>(config.permissions);
  const save = useMutation({ mutationFn: () => saveRolePermissions(config.role, selected), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["role-permissions"] }) });
  const isDirty = selected.length !== config.permissions.length || config.permissions.some(permission => !selected.includes(permission));
  function toggle(permission: Permission) {
    setSelected(current => current.includes(permission) ? current.filter(item => item !== permission) : [...current, permission]);
  }
  return <section className="panel permission-card"><div className="panel-heading"><div><h2>{formatRole(config.role)}</h2><p>Choose the actions available to this role.</p></div><span className="permission-count">{selected.length} permissions</span></div><div className="permission-options">{available.map(permission => <label key={permission} className="permission-option"><input type="checkbox" checked={selected.includes(permission)} onChange={() => toggle(permission)} /><span><strong>{permissionLabels[permission]}</strong><small>{permission}</small></span></label>)}</div>{save.isError && <div className="inline-error permission-error">{save.error.message}</div>}{save.isSuccess && <div className="permission-saved">Permissions saved and audited.</div>}<div className="permission-actions"><button className="primary-button" disabled={!isDirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? <LoaderCircle className="spin" size={14} /> : null}Save changes</button></div></section>;
}

function EmployeeDialog({ employee, onClose, onAddDepartment, onSubmit, busy, error }: { employee: EmployeeRow | null; onClose: () => void; onAddDepartment: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; busy: boolean; error: string }) {
  const departments = useQuery({ queryKey: ["departments"], queryFn: getDepartments });
  if (!employee) return <div className="employee-create-page"><div className="employee-create-title"><button type="button" onClick={onClose} aria-label="Back to employees"><ChevronLeft size={25}/></button><h1>Add Employee</h1>{departments.data?.length===0&&<button type="button" className="wg-departments-button" onClick={onAddDepartment}><Building2 size={17}/>Add Department</button>}</div><section className="employee-create-card"><h2>Employee Details</h2>{departments.data?.length===0&&<div className="inline-error employee-create-error">Create a department first. Departments are managed from this Employees page.</div>}<form className="employee-create-form" onSubmit={onSubmit}><label>Full Name <b>*</b><input name="name" required minLength={2} maxLength={120} placeholder="Enter full name"/></label><label>Employee ID <b>*</b><input name="employeeNumber" required maxLength={80} placeholder="e.g. EMP005"/></label><label>Email <b>*</b><input name="email" type="email" required maxLength={254} placeholder="name@company.com"/></label><label>Department <b>*</b><select name="departmentId" required defaultValue="" disabled={departments.isPending||departments.isError||!departments.data?.length}><option value="" disabled>Select department</option>{departments.data?.map(department=><option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label>Designation <b>*</b><select name="designation" defaultValue="Employee"><option>Employee</option><option>Manager</option><option>Team Lead</option></select></label><div className="employee-monitoring employee-monitor-setup"><Monitor size={24}/><span><strong>Monitoring setup</strong><small>Enroll and assign a work device after adding this employee.</small></span></div><aside className="employee-monitor-notice"><Info size={25}/><div><strong>Monitoring Notice</strong><p>By adding this employee, you acknowledge that the employee?s work device will be monitored under your organization?s workplace monitoring policy, including application usage, website access, activity and authorized screenshots.</p></div></aside>{departments.isError&&<div className="inline-error employee-create-error">Departments could not be loaded. Please try again before adding the employee.</div>}{error&&<div className="inline-error employee-create-error"><X size={15}/>{error}</div>}<div className="employee-create-actions"><button type="button" className="employee-create-cancel" onClick={onClose}>Cancel</button><button className="employee-create-submit" disabled={busy||departments.isError||departments.isPending||!departments.data?.length}>{busy?<LoaderCircle className="spin" size={17}/>:<UserRound size={19}/>}Add Employee</button></div></form></section></div>;
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="employee-dialog-title"><div className="modal-heading"><div><div className="eyebrow">ORGANIZATION DIRECTORY</div><h2 id="employee-dialog-title">{employee ? "Edit employee" : "Add employee"}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button></div><form className="employee-form" onSubmit={onSubmit}><label>Full name<input name="name" required minLength={2} maxLength={120} defaultValue={employee?.name ?? ""} /></label><label>Work email<input name="email" type="email" required maxLength={254} defaultValue={employee?.email ?? ""} /></label><div className="form-two"><label>Employee ID<input name="employeeNumber" maxLength={80} defaultValue={employee?.employeeNumber ?? ""} /></label><label>External HRMS ID<input name="externalId" maxLength={120} defaultValue={employee?.externalId ?? ""} /></label></div><div className="form-two"><label>Designation<input name="designation" maxLength={120} defaultValue={employee?.designation ?? ""} /></label><label>Work location<input name="workLocation" maxLength={120} defaultValue={employee?.workLocation ?? ""} /></label></div><label>Department<select name="departmentId" required defaultValue={employee?.departmentId ?? ""}><option value="" disabled>{employee ? "No department assigned" : "Select department"}</option>{departments.isError && employee?.departmentId && <option value={employee.departmentId}>{employee.department?.name ?? "Current department"}</option>}{departments.data?.map(department => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>{employee && <label>Employment status<select name="status" defaultValue={employee.status}><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>}{departments.isError && <div className="inline-error">Departments could not be loaded. Please retry before creating an employee.</div>}{error && <div className="inline-error"><X size={15} />{error}</div>}<div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={busy||departments.isError||(!employee&&!departments.data?.length)}>{busy ? <LoaderCircle className="spin" size={15} /> : null}{employee ? "Save changes" : "Create employee"}</button></div></form></section></div>;
}

function DepartmentManagerDialog({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const departments = useQuery({ queryKey: ["departments"], queryFn: getDepartments });
  const [editing, setEditing] = useState<DepartmentRow | null>(null);
  const [error, setError] = useState("");
  const create = useMutation({ mutationFn: createDepartment, onSuccess: () => { setError(""); onChanged(); (document.getElementById("department-name") as HTMLInputElement | null)?.form?.reset(); }, onError: issue => setError(issue instanceof Error ? issue.message : "Could not create department") });
  const update = useMutation({ mutationFn: ({ id, name }: { id: string; name: string }) => updateDepartment(id, name), onSuccess: () => { setEditing(null); setError(""); onChanged(); }, onError: issue => setError(issue instanceof Error ? issue.message : "Could not rename department") });
  const remove = useMutation({ mutationFn: deleteDepartment, onSuccess: () => { setError(""); onChanged(); }, onError: issue => setError(issue instanceof Error ? issue.message : "Could not delete department") });
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    const form = new FormData(event.currentTarget);
    create.mutate(String(form.get("departmentName") ?? "").trim());
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!editing) return;
    const form = new FormData(event.currentTarget);
    update.mutate({ id: editing.id, name: String(form.get("name") ?? "").trim() });
  }
  function removeDepartment(department: DepartmentRow) {
    if (department.employeeCount > 0) return;
    if (window.confirm(`Delete the ${department.name} department?`)) remove.mutate(department.id);
  }
  return <section className="wg-department-panel" aria-labelledby="department-panel-title"><div className="wg-department-heading"><div><span className="wg-department-eyebrow">ORGANIZATION STRUCTURE</span><h2 id="department-panel-title">Departments</h2><p>Add departments here before assigning employees.</p></div><button type="button" className="wg-department-close" onClick={onClose} aria-label="Close departments"><X size={18}/></button></div><form className="department-create" onSubmit={add}><label htmlFor="department-name">Add department</label><div><input id="department-name" name="departmentName" minLength={2} maxLength={100} required placeholder="Department name" /><button className="primary-button" disabled={create.isPending}><Plus size={14} />Add Department</button></div></form>{error && <div className="inline-error"><X size={15} />{error}</div>}{departments.isPending ? <div className="page-loading compact-loading"><LoaderCircle className="spin" />Loading departments</div> : departments.isError ? <div className="inline-error">Department records could not be loaded: {departments.error.message}</div> : departments.data.length === 0 ? <EmptyState icon={Building2} title="No departments yet" detail="Create a department to organize employees." compact /> : <div className="department-table-wrap"><table><thead><tr><th>DEPARTMENT</th><th>EMPLOYEES</th><th>MANAGE</th></tr></thead><tbody>{departments.data.map(department => <tr key={department.id}><td>{editing?.id === department.id ? <form className="department-rename" onSubmit={save}><input name="name" autoFocus required minLength={2} maxLength={100} defaultValue={department.name} aria-label="Department name" /></form> : department.name}</td><td>{department.employeeCount}</td><td>{editing?.id === department.id ? <><button type="button" className="text-button" disabled={update.isPending} onClick={event => { const form = event.currentTarget.closest("tr")?.querySelector("form"); if (form) form.requestSubmit(); }}>Save</button><button type="button" className="text-button muted-action" onClick={() => setEditing(null)}>Cancel</button></> : <><button type="button" className="text-button" onClick={() => { setEditing(department); setError(""); }}>Rename</button><button type="button" className="text-button danger-action" disabled={remove.isPending||department.employeeCount>0} title={department.employeeCount>0?"Move employees to another department first":"Delete department"} onClick={() => removeDepartment(department)}>Delete</button></>}</td></tr>)}</tbody></table></div>}</section>;
}

function UnavailablePage() { return <div className="unavailable"><div className="metric-icon purple"><Activity size={18} /></div><div className="eyebrow">PHASE 1 FOUNDATION</div><h1>This workspace is being prepared</h1><p className="muted">This module will become available as its API and policy workflows are implemented.</p><NavLink to="/" className="primary-button">Back to overview</NavLink></div>; }
function EmptyState({ icon: Icon, title, detail, compact = false }: { icon: typeof Activity; title: string; detail: string; compact?: boolean }) { return <div className={`empty-state ${compact ? "compact" : ""}`}><div className="empty-icon"><Icon size={19} /></div><strong>{title}</strong><p>{detail}</p></div>; }
function WorkspaceSubnav({ links }: { links: Array<{ label: string; to: string }> }) { return <nav className="module-nav" aria-label="Related workspace pages">{links.map(link => <NavLink key={link.to} to={link.to} end>{link.label}</NavLink>)}</nav>; }
function initials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase(); }
function formatRole(role: string) { return role.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, s => s.toUpperCase()); }
