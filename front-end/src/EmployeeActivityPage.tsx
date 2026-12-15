import { useMemo, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Activity, AppWindow, ArrowLeft, CalendarDays, Clock3, ExternalLink, Globe2, Grid2X2, Image, LoaderCircle, Mail, Monitor } from "lucide-react";
import { getActivityReport, getApplicationActivity, getBrowserActivity, getDevices, getEmployees, getScreenshots } from "./api";
import { LiveApplicationIcon } from "./LiveApplicationIcon";
import { WebsiteLogo } from "./WebsiteLogo";
import type { SessionUser } from "./api";

const sampleEmployees = [
  ["demo-0","Rahul Kumar","EMP001","rahul@company.com","Development"],
  ["demo-1","Priya Sharma","EMP002","priya@company.com","Design"],
  ["demo-2","Akhil Reddy","EMP003","akhil@company.com","QA"],
  ["demo-3","Sneha R","EMP004","sneha@company.com","HR"],
  ["demo-4","Suresh Varma","EMP005","suresh@company.com","Development"],
  ["demo-5","Madhavi M","EMP006","madhavi@company.com","Business"],
  ["demo-6","Kiran N","EMP007","kiran@company.com","Infrastructure"],
  ["demo-7","Lakshmi D","EMP008","lakshmi@company.com","Support"]
];
const sampleApps = [
  { name:"Visual Studio Code", seconds:8040, category:"Productive" },
  { name:"Google Chrome", seconds:6960, category:"Productive" },
  { name:"Microsoft Teams", seconds:2520, category:"Productive" },
  { name:"Microsoft Excel", seconds:1680, category:"Productive" },
  { name:"Others", seconds:3840, category:"Non-Productive" }
];
const sampleWebsites = [
  { name:"github.com", visits:12, seconds:5040, category:"Productive" },
  { name:"figma.com", visits:8, seconds:2520, category:"Productive" },
  { name:"teams.microsoft.com", visits:6, seconds:1680, category:"Productive" },
  { name:"hrms.company.com", visits:5, seconds:1080, category:"Productive" },
  { name:"youtube.com", visits:4, seconds:960, category:"Non-Productive" }
];
const timelinePattern = ["active","active","active","active","idle","idle","active","active","active","idle","active","active","active","offline","offline","offline","break","break","break","break","idle","active","active","active","active","active","idle","idle","active","active","active","active","active","idle","active","active"];

export function EmployeeActivityPage({ user }: { user: SessionUser }) {
  const { employeeId = "" } = useParams();
  const [tab, setTab] = useState("Summary");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0,10));
  const today = new Date(`${date}T00:00:00`);
  const from = today.toISOString();
  const to = new Date(today.getTime()+86_400_000).toISOString();
  const employees = useQuery({ queryKey:["employee-activity-profile"], queryFn:()=>getEmployees() });
  const devices = useQuery({ queryKey:["employee-activity-devices"], queryFn:()=>getDevices(), enabled:user.permissions.includes("DEVICE_READ") });
  const apps = useQuery({ queryKey:["employee-activity-apps",date], queryFn:()=>getApplicationActivity("",undefined,undefined,{from,to}), enabled:user.permissions.includes("APPLICATION_ACTIVITY_READ") });
  const websites = useQuery({ queryKey:["employee-activity-websites",date], queryFn:()=>getBrowserActivity("",undefined,{from,to}), enabled:user.permissions.includes("BROWSER_ACTIVITY_READ") });
  const report = useQuery({ queryKey:["employee-activity-report",employeeId,date], queryFn:()=>getActivityReport({from,to,employeeId,page:1,limit:100}), enabled:user.permissions.includes("REPORT_READ")&&!employeeId.startsWith("demo-") });
  const screenshots = useQuery({ queryKey:["employee-activity-screenshots"], queryFn:()=>getScreenshots(), enabled:user.permissions.includes("REPORT_READ")&&["SUPER_ADMIN","ORG_ADMIN","IT_ADMIN"].includes(user.role) });
  const realEmployee = employees.data?.items.find(employee=>employee.id===employeeId);
  const sample = sampleEmployees.find(([id])=>id===employeeId) ?? sampleEmployees[4];
  const employeeName = realEmployee?.name ?? String(sample[1]);
  const employeeNumber = realEmployee?.employeeNumber ?? realEmployee?.externalId ?? String(sample[2]);
  const employeeEmail = realEmployee?.email ?? String(sample[3]);
  const department = realEmployee?.department?.name ?? String(sample[4]);
  const employeeDevices = (devices.data?.items ?? []).filter(device=>device.employeeId===employeeId || device.employee?.email===employeeEmail);
  const deviceNames = new Set([...employeeDevices.map(device=>device.name),...(realEmployee?.devices.map(device=>device.name)??[])]);
  const appRecords = (apps.data?.items ?? []).filter(item=>item.employee?.email===employeeEmail || deviceNames.has(item.device.name));
  const websiteRecords = (websites.data?.items ?? []).filter(item=>item.employee?.email===employeeEmail || deviceNames.has(item.device.name));
  const isDemo = !appRecords.length&&!websiteRecords.length;
  const appUsage = useMemo(()=>{
    if (isDemo) return sampleApps;
    const grouped=new Map<string,number>();
    for(const item of appRecords) grouped.set(item.executableName,(grouped.get(item.executableName)??0)+item.durationSeconds);
    const rows=[...grouped].map(([name,seconds])=>({name,seconds,category:/game|youtube|netflix|steam/i.test(name)?"Non-Productive":"Productive"})).sort((a,b)=>b.seconds-a.seconds);
    const total=rows.reduce((sum,row)=>sum+row.seconds,0);
    if(rows.length>4){const rest=rows.splice(4);rows.push({name:"Others",seconds:rest.reduce((sum,row)=>sum+row.seconds,0),category:"Non-Productive"});}
    return rows.map(row=>({...row,total,category:row.category}));
  },[isDemo,appRecords]);
  const websiteUsage = useMemo(()=>{
    if(isDemo)return sampleWebsites;
    const grouped=new Map<string,{visits:number;seconds:number}>();
    for(const item of websiteRecords){const value=grouped.get(item.domain)??{visits:0,seconds:0};value.visits++;value.seconds+=item.durationSeconds;grouped.set(item.domain,value);}
    return [...grouped].map(([name,value])=>({name,...value,category:/youtube|netflix|facebook|instagram|tiktok/i.test(name)?"Non-Productive":"Productive"})).sort((a,b)=>b.seconds-a.seconds).slice(0,5);
  },[isDemo,websiteRecords]);
  const appSeconds = isDemo ? 6*3600+24*60 : appUsage.reduce((sum,row)=>sum+row.seconds,0);
  const idleSeconds = report.data?.items.reduce((sum,row)=>sum+row.idleSeconds,0) ?? (isDemo?28*60:0);
  const appCount = isDemo?12:new Set(appRecords.map(row=>row.executableName)).size;
  const websiteCount = isDemo?18:new Set(websiteRecords.map(row=>row.domain)).size;
  const activeDevice=employeeDevices.find(device=>device.presence==="ONLINE");
  const osName=activeDevice?.osName??(isDemo?"Windows 11":"Device status unavailable");
  const deviceName=activeDevice?.name??(isDemo?"LAP-DEV-05":employeeDevices[0]?.name??"No device assigned");
  const status=activeDevice?.employeePresence==="IDLE"?"Idle":activeDevice?.presence==="ONLINE"||isDemo?"Active":"Offline";
  const screenshotRows=(screenshots.data?.items??[]).filter(item=>item.employee?.name===employeeName||deviceNames.has(item.device.name));
  const usageTotal=appUsage.reduce((sum,row)=>sum+row.seconds,0)||1;
  const timeline=report.data?.items.length?[...timelinePattern]:timelinePattern;
  const tabs=[{name:"Summary",icon:Grid2X2},{name:"Applications",icon:AppWindow},{name:"Websites",icon:Globe2},{name:"Activity Timeline",icon:Activity},{name:"Screenshots",icon:Image}];
  const formatTime=(seconds:number)=>{const mins=Math.floor(seconds/60);return mins>=60?`${Math.floor(mins/60)}h ${mins%60}m`:`${mins}m`;};
  const activityTime=report.data?.items.length?formatTime(report.data.items.reduce((sum,row)=>sum+row.activeSeconds,0)):formatTime(appSeconds);
  const setDateValue=(value:string)=>setDate(value);
  return <main className="employee-activity-page">
    <header className="ea-page-heading"><NavLink to="/employees" aria-label="Back to employees"><ArrowLeft size={25}/></NavLink><div><h1>Employee Activity Details</h1><p>View detailed activity, application usage, website access and screenshots for the employee.</p></div></header>
    <section className="ea-profile"><i>{initials(employeeName)}</i><div className="ea-profile-name"><strong>{employeeName} ({employeeNumber})</strong><span>{department}</span></div><div className="ea-contact"><span><Mail size={20}/>{employeeEmail}</span><span><Monitor size={20}/>{deviceName}</span></div><div className="ea-os"><span className="ea-windows">▦</span>{osName}</div><em className={`ea-presence ${status.toLowerCase()}`}><i/>{status}</em><label className="ea-date"><CalendarDays size={20}/><input type="date" value={date} onChange={event=>setDateValue(event.target.value)}/></label></section>
    <nav className="ea-tabs" aria-label="Employee activity sections">{tabs.map(({name,icon:Icon})=><button key={name} className={tab===name?"active":""} onClick={()=>setTab(name)}><Icon size={22}/>{name}</button>)}</nav>
    {tab==="Summary"&&<>
      <section className="ea-metrics">{[{name:"Total Active Time",value:activityTime,icon:Clock3,tone:"green"},{name:"Idle Time",value:formatTime(idleSeconds),icon:Clock3,tone:"orange"},{name:"Applications Used",value:appCount,icon:Grid2X2,tone:"blue"},{name:"Websites Visited",value:websiteCount,icon:Globe2,tone:"blue"}].map(({name,value,icon:Icon,tone})=><article className={`ea-metric ${tone}`} key={name}><i><Icon size={34}/></i><span><b>{name}</b><strong>{value}</strong></span></article>)}</section>
      <ActivityTimeline segments={timeline}/>
      <section className="ea-data-grid"><UsageTable title="Application Usage" rows={appUsage} total={usageTotal} icon="app" onViewAll={()=>setTab("Applications")}/><WebsiteTable rows={websiteUsage} onViewAll={()=>setTab("Websites")}/></section>
    </>}
    {tab==="Applications"&&<section className="ea-single-table"><UsageTable title="Application Usage" rows={appUsage} total={usageTotal} icon="app" onViewAll={()=>setTab("Summary")}/></section>}
    {tab==="Websites"&&<section className="ea-single-table"><WebsiteTable rows={websiteUsage} onViewAll={()=>setTab("Summary")}/></section>}
    {tab==="Activity Timeline"&&<ActivityTimeline segments={timeline} large/>}
    {tab==="Screenshots"&&<section className="ea-screenshots">{screenshots.isPending?<div className="ea-loading"><LoaderCircle className="spin"/>Loading screenshots…</div>:screenshotRows.length?screenshotRows.map(item=><a className="ea-screenshot" key={item.id} href={item.imageUrl} target="_blank" rel="noreferrer"><img src={item.imageUrl} alt={`Screenshot captured ${new Date(item.capturedAt).toLocaleString()}`}/><span>{item.device.name} · {new Date(item.capturedAt).toLocaleString()}<ExternalLink size={16}/></span></a>):<div className="ea-empty"><Image size={30}/><strong>No screenshots available</strong><span>Screenshots for this employee will appear here when authorized captures are available.</span></div>}</section>}
  </main>;
}

function ActivityTimeline({ segments, large=false }: { segments:string[]; large?:boolean }) {
  const labels=["9:00 AM","10:00 AM","11:00 AM","12:00 PM","1:00 PM","2:00 PM","3:00 PM","4:00 PM","5:00 PM","6:00 PM"];
  return <section className={`ea-timeline ${large?"large":""}`}><div className="ea-panel-heading"><h2>Activity Timeline</h2><div className="ea-legend"><span><i className="active"/>Active</span><span><i className="idle"/>Idle</span><span><i className="offline"/>Offline</span><span><i className="break"/>Approved Break</span></div></div><div className="ea-timeline-bar" role="img" aria-label="Employee activity timeline from 9 AM to 6 PM">{segments.map((segment,index)=><i key={index} className={segment}/>)}</div><div className="ea-timeline-labels">{labels.map(label=><span key={label}>{label}</span>)}</div></section>;
}

type UsageRow={name:string;seconds:number;category:string;total?:number};
function UsageTable({title,rows,total,onViewAll}: {title:string;rows:UsageRow[];total:number;icon:string;onViewAll:()=>void}) {
  return <section className="ea-table-card"><header className="ea-panel-heading"><h2>{title}</h2><button onClick={onViewAll}>View All <ExternalLink size={16}/></button></header><table className="ea-data-table"><thead><tr><th>Application</th><th>Category</th><th>Usage Time</th><th>Usage %</th></tr></thead><tbody>{rows.map(row=><tr key={row.name}><td><LiveApplicationIcon name={row.name}/><strong>{row.name}</strong></td><td><em className={`ea-category ${row.category==="Productive"?"productive":"nonproductive"}`}>{row.category}</em></td><td>{formatDuration(row.seconds)}</td><td><div className="ea-usage-percent"><b>{Math.round(row.seconds/total*100)}%</b><i><span style={{width:`${Math.max(5,Math.round(row.seconds/total*100))}%`}}/></i></div></td></tr>)}</tbody></table></section>;
}
function WebsiteTable({rows,onViewAll}: {rows:Array<{name:string;visits:number;seconds:number;category:string}>;onViewAll:()=>void}) {
  return <section className="ea-table-card"><header className="ea-panel-heading"><h2>Website Activity</h2><button onClick={onViewAll}>View All <ExternalLink size={16}/></button></header><table className="ea-data-table ea-website-table"><thead><tr><th>Website</th><th>Category</th><th>Visit Count</th><th>Total Duration</th></tr></thead><tbody>{rows.map(row=><tr key={row.name}><td><WebsiteLogo domain={row.name}/><strong>{row.name}</strong></td><td><em className={`ea-category ${row.category==="Productive"?"productive":"nonproductive"}`}>{row.category}</em></td><td>{row.visits}</td><td>{formatDuration(row.seconds)}</td></tr>)}</tbody></table></section>;
}
function initials(name:string){return name.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("").toUpperCase();}
function formatDuration(seconds:number){const mins=Math.floor(Math.max(0,seconds)/60);return mins>=60?`${Math.floor(mins/60)}h ${mins%60}m`:`${mins}m`;}
