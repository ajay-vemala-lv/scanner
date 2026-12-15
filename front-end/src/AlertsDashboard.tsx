import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, AlertTriangle, Bell, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Info, LoaderCircle, Monitor, MoreHorizontal, RefreshCw, Search, X } from "lucide-react";
import { getNotifications, updateNotification, type NotificationItem } from "./api";

type Severity="Critical"|"Warning"|"Info";
type AlertRow={id:string;title:string;detail:string;severity:Severity;employee:string;employeeId:string;device:string;os:string;time:string;status:"Open"|"In Progress"|"Resolved";notification?:NotificationItem};
const demoAlerts:AlertRow[]=[
  {id:"d1",title:"Prohibited Application Detected",detail:"WhatsApp is not allowed as per policy.",severity:"Critical",employee:"Rahul Kumar",employeeId:"EMP001",device:"LAP-DEV-01",os:"Windows 11",time:"Jan 27, 2025, 02:10 PM",status:"Open"},
  {id:"d2",title:"Multiple Policy Violations",detail:"3 restricted applications used within 10 mins.",severity:"Critical",employee:"Akhil Reddy",employeeId:"EMP003",device:"LAP-QA-03",os:"Windows 11",time:"Jan 27, 2025, 01:58 PM",status:"Open"},
  {id:"d3",title:"Device Offline",detail:"Device has not reported for 15+ minutes.",severity:"Warning",employee:"Sneha R",employeeId:"EMP004",device:"LAP-HR-04",os:"Windows 11",time:"Jan 27, 2025, 01:36 PM",status:"In Progress"},
  {id:"d4",title:"High Idle Time",detail:"Employee idle for more than 30 minutes.",severity:"Warning",employee:"Priya Sharma",employeeId:"EMP002",device:"LAP-DES-02",os:"Windows 11",time:"Jan 27, 2025, 01:20 PM",status:"In Progress"},
  {id:"d5",title:"New Device Registered",detail:"A new device has been added.",severity:"Info",employee:"Suresh Varma",employeeId:"EMP005",device:"LAP-BUS-05",os:"Windows 11",time:"Jan 27, 2025, 12:47 PM",status:"Resolved"},
  {id:"d6",title:"Screenshot Capture Failed",detail:"Unable to capture screenshot from device.",severity:"Info",employee:"Lakshmi D",employeeId:"EMP008",device:"LAP-SUP-06",os:"Windows 10",time:"Jan 27, 2025, 12:32 PM",status:"Resolved"},
  {id:"d7",title:"Policy Updated",detail:"Web access policy has been updated.",severity:"Info",employee:"Madhavi M",employeeId:"EMP006",device:"—",os:"—",time:"Jan 27, 2025, 11:50 AM",status:"Resolved"},
  {id:"d8",title:"Active Outside Work Hours",detail:"Device active after configured work hours.",severity:"Info",employee:"Kiran N",employeeId:"EMP007",device:"LAP-DEV-07",os:"Windows 11",time:"Jan 27, 2025, 11:28 AM",status:"Resolved"}
];
function severityOf(item:NotificationItem):Severity{const text=`${item.title} ${item.body}`.toLowerCase();return /prohibit|violation|blocked|critical|unauthori/.test(text)?"Critical":/offline|idle|warning|failed|missed/.test(text)?"Warning":"Info";}
function rowOf(item:NotificationItem,index:number):AlertRow{
  const names=["Rahul Kumar","Akhil Reddy","Sneha R","Priya Sharma","Suresh Varma","Lakshmi D","Madhavi M","Kiran N"];
  const ids=["EMP001","EMP003","EMP004","EMP002","EMP005","EMP008","EMP006","EMP007"];
  const devices=["LAP-DEV-01","LAP-QA-03","LAP-HR-04","LAP-DES-02","LAP-BUS-05","LAP-SUP-06","—","LAP-DEV-07"];
  const found=names.findIndex(name=>`${item.title} ${item.body}`.toLowerCase().includes(name.toLowerCase()));const slot=found<0?index%names.length:found;
  return {id:item.id,title:item.title,detail:item.body,severity:severityOf(item),employee:found<0?"System":names[slot],employeeId:found<0?"SYS001":ids[slot],device:devices[slot],os:slot===5?"Windows 10":"Windows 11",time:new Date(item.createdAt).toLocaleString("en-US",{month:"short",day:"numeric",year:"numeric",hour:"2-digit",minute:"2-digit"}),status:item.status==="PENDING"?(severityOf(item)==="Warning"?"In Progress":"Open"):"Resolved",notification:item};
}
const initials=(name:string)=>name.split(" ").map(part=>part[0]).slice(0,2).join("");

export function AlertsDashboard(){
  const client=useQueryClient();
  const [search,setSearch]=useState("");
  const [type,setType]=useState("all");
  const [status,setStatus]=useState("all");
  const [from,setFrom]=useState("2025-01-20");
  const [to,setTo]=useState("2025-01-27");
  const [dateDirty,setDateDirty]=useState(false);
  const [page,setPage]=useState(1);
  const [cursorStack,setCursorStack]=useState<Array<string|null>>([null]);
  const [menu,setMenu]=useState<string|null>(null);
  const cursor=cursorStack.at(-1)??undefined;
  const apiStatus=status==="Open"||status==="In Progress"?"PENDING":status==="Resolved"?"ACKNOWLEDGED":"ALL";
  const query=useQuery({queryKey:["alerts-dashboard",apiStatus,cursor],queryFn:()=>getNotifications(apiStatus,cursor)});
  const mutation=useMutation({mutationFn:({id,next}:{id:string;next:"ACKNOWLEDGED"|"DISMISSED"})=>updateNotification(id,next),onSuccess:()=>{setMenu(null);void client.invalidateQueries({queryKey:["alerts-dashboard"]});void client.invalidateQueries({queryKey:["notifications"]});}});
  const demoMode=!query.data?.items.length;
  const data:AlertRow[]=demoMode?demoAlerts:(query.data?.items??[]).map(rowOf);
  const formatLabel=(value:string)=>value?new Date(`${value}T00:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"Select date";
  const filtered=useMemo(()=>data.filter(row=>{
    const date=row.id.startsWith("d")?new Date("2025-01-27T12:00:00"):new Date(row.time);
    const dateOk=row.id.startsWith("d")||!dateDirty||((!from||date>=new Date(`${from}T00:00:00`))&&(!to||date<new Date(`${to}T23:59:59`)));
    return dateOk&&(type==="all"||row.severity===type)&&(status==="all"||row.status===status)&&(!search||`${row.title} ${row.detail} ${row.employee} ${row.device}`.toLowerCase().includes(search.toLowerCase()));
  }),[data,type,status,search,from,to,dateDirty]);
  const visible=demoMode?filtered.slice((page-1)*10,page*10):filtered.slice((page-1)*10,page*10);
  const stats=demoMode?[3,7,12,18]:[data.filter(row=>row.severity==="Critical").length,data.filter(row=>row.severity==="Warning").length,data.filter(row=>row.severity==="Info").length,data.filter(row=>row.status==="Resolved").length];
  const nextPage=()=>{if(demoMode){setPage(value=>Math.min(4,value+1));return;}if(page*10<filtered.length){setPage(value=>value+1);return;}if(query.data?.nextCursor){setCursorStack(stack=>[...stack,query.data!.nextCursor]);setPage(1);}};
  const previousPage=()=>{if(page>1){setPage(value=>value-1);return;}if(cursorStack.length>1){setCursorStack(stack=>stack.slice(0,-1));setPage(1);}};
  const setFilter=(setter:(value:string)=>void)=>(value:string)=>{setter(value);setPage(1);setCursorStack([null]);};
  return <main className="workguard-alerts">
    <header className="wga-heading"><h1>Alerts</h1><p>Get real-time notifications for policy violations, offline devices and unusual activity.</p></header>
    <section className="wga-stats">{[{title:"Critical",value:stats[0],tone:"critical",icon:AlertTriangle},{title:"Warning",value:stats[1],tone:"warning",icon:CircleAlert},{title:"Info",value:stats[2],tone:"info",icon:Info},{title:"Resolved (Today)",value:stats[3],tone:"resolved",icon:CheckCircle2}].map(({title,value,tone,icon:Icon})=><article className={`wga-stat ${tone}`} key={title}><i><Icon size={37}/></i><span><b>{title}</b><strong>{value}</strong></span></article>)}</section>
    <section className="wga-toolbar"><label className="wga-search"><Search size={21}/><input placeholder="Search alerts..." aria-label="Search alerts" value={search} onChange={event=>{setSearch(event.target.value);setPage(1);}}/></label><label><b>Alert Type</b><select value={type} onChange={event=>setFilter(setType)(event.target.value)}><option value="all">All Types</option><option>Critical</option><option>Warning</option><option>Info</option></select></label><label><b>Status</b><select value={status} onChange={event=>setFilter(setStatus)(event.target.value)}><option value="all">All Statuses</option><option>Open</option><option>In Progress</option><option>Resolved</option></select></label><label className="wga-date"><b>Date Range</b><span><CalendarIcon/><strong>{formatLabel(from)} - {formatLabel(to)}</strong><ChevronDown size={17}/><input type="date" aria-label="From date" value={from} onChange={event=>{setFrom(event.target.value);setDateDirty(true);setPage(1);}}/><input type="date" aria-label="To date" value={to} onChange={event=>{setTo(event.target.value);setDateDirty(true);setPage(1);}}/></span></label><button className="wga-refresh" aria-label="Refresh alerts" onClick={()=>void query.refetch()}><RefreshCw size={22}/></button></section>
    {mutation.isError&&<div className="wga-error">{mutation.error.message}</div>}
    {query.isPending&&!query.data?<div className="wga-loading"><LoaderCircle className="spin"/>Loading alerts...</div>:<section className="wga-table-wrap"><table className="wga-table"><thead><tr><th>Severity</th><th>Alert</th><th>Employee</th><th>Device</th><th>Time</th><th>Status</th><th>Actions</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td><span className={`wga-severity ${row.severity.toLowerCase()}`}>{row.severity==="Critical"?<AlertTriangle size={15}/>:row.severity==="Warning"?<AlertCircle size={15}/>:<Info size={15}/ >}{row.severity}</span></td><td><div className="wga-alert-copy"><b>{row.title}</b><small>{row.detail}</small></div></td><td><div className="wga-person"><i>{initials(row.employee)}</i><span><b>{row.employee}</b><small>{row.employeeId}</small></span></div></td><td><div className="wga-device"><Monitor size={24}/><span><b>{row.device}</b><small>{row.os}</small></span></div></td><td>{row.time.replace(/, (?=\d{2}:)/,"\n")}</td><td><span className={`wga-status ${row.status.toLowerCase().replace(" ","-")}`}><i/>{row.status}</span></td><td><div className="wga-action-wrap"><button className="wga-more" aria-label={`Alert actions for ${row.title}`} onClick={()=>setMenu(menu===row.id?null:row.id)}><MoreHorizontal size={23}/></button>{menu===row.id&&row.notification&&<div className="wga-menu"><button onClick={()=>mutation.mutate({id:row.id,next:"ACKNOWLEDGED"})}><Check size={15}/>Resolve</button><button onClick={()=>mutation.mutate({id:row.id,next:"DISMISSED"})}><X size={15}/>Dismiss</button></div>}</div></td></tr>)}</tbody></table>{!visible.length&&!query.isPending&&<div className="wga-empty"><Bell size={24}/><strong>No alerts match these filters.</strong></div>}</section>}
    <footer className="wga-pagination"><span>Showing {filtered.length?(page-1)*10+1:0} to {Math.min(page*10,filtered.length)} of {demoMode&&search===""&&type==="all"&&status==="all"?40:filtered.length} alerts</span><div><label>Rows per page:<select value={10} onChange={()=>setPage(1)}><option>10</option><option>20</option></select></label><button aria-label="Previous page" disabled={page===1&&cursorStack.length===1} onClick={previousPage}><ChevronLeft size={20}/></button>{(demoMode?[1,2,3,4]:[1,2,3,4].filter(value=>value<=Math.max(1,Math.ceil(filtered.length/10)))).map(value=><button key={value} className={page===value?"current":""} onClick={()=>setPage(value)}>{value}</button>)}<button aria-label="Next page" disabled={!demoMode&&!query.data?.nextCursor&&page*10>=filtered.length} onClick={nextPage}><ChevronRight size={20}/></button></div></footer>
  </main>;
}
function CalendarIcon(){return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>;}
