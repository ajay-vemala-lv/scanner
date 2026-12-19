import { useMemo, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Activity, AppWindow, ArrowLeft, CalendarDays, Clock3, ExternalLink, Globe2, Grid2X2, Image, LoaderCircle, Mail, Monitor } from "lucide-react";
import { getActivityReport, getApplicationActivity, getBrowserActivity, getAllDevices, getAllEmployees, getScreenshots } from "./api";
import { LiveApplicationIcon } from "./LiveApplicationIcon";
import { WebsiteLogo } from "./WebsiteLogo";
import type { SessionUser } from "./api";


export function EmployeeActivityPage({ user }: { user: SessionUser }) {
  const { employeeId = "" } = useParams();
  const [tab, setTab] = useState("Summary");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0,10));
  const today = new Date(`${date}T00:00:00`);
  const from = today.toISOString();
  const to = new Date(today.getTime()+86_400_000).toISOString();
  const employees = useQuery({ queryKey:["employee-activity-profile"], queryFn:getAllEmployees });
  const devices = useQuery({ queryKey:["employee-activity-devices"], queryFn:getAllDevices, enabled:user.permissions.includes("DEVICE_READ") });
  const apps = useQuery({ queryKey:["employee-activity-apps",date], queryFn:()=>getApplicationActivity("",undefined,undefined,{from,to}), enabled:user.permissions.includes("APPLICATION_ACTIVITY_READ") });
  const websites = useQuery({ queryKey:["employee-activity-websites",date], queryFn:()=>getBrowserActivity("",undefined,{from,to}), enabled:user.permissions.includes("BROWSER_ACTIVITY_READ") });
  const report = useQuery({ queryKey:["employee-activity-report",employeeId,date], queryFn:()=>getActivityReport({from,to,employeeId,page:1,limit:100}), enabled:user.permissions.includes("REPORT_READ") });
  const screenshots = useQuery({ queryKey:["employee-activity-screenshots"], queryFn:()=>getScreenshots(), enabled:user.permissions.includes("REPORT_READ")&&["SUPER_ADMIN","ORG_ADMIN","IT_ADMIN"].includes(user.role) });
  const realEmployee = employees.data?.find(employee=>employee.id===employeeId);
  const employeeName = realEmployee?.name ?? "Employee not found";
  const employeeNumber = realEmployee?.employeeNumber ?? realEmployee?.externalId ?? "?";
  const employeeEmail = realEmployee?.email ?? "?";
  const department = realEmployee?.department?.name ?? "Unassigned";
  const employeeDevices = (devices.data ?? []).filter(device=>device.employeeId===employeeId || device.employee?.email===employeeEmail);
  const deviceNames = new Set([...employeeDevices.map(device=>device.name),...(realEmployee?.devices.map(device=>device.name)??[])]);
  const appRecords = (apps.data?.items ?? []).filter(item=>item.employee?.email===employeeEmail || deviceNames.has(item.device.name));
  const websiteRecords = (websites.data?.items ?? []).filter(item=>item.employee?.email===employeeEmail || deviceNames.has(item.device.name));

  const appUsage = useMemo(()=>{
    const grouped=new Map<string,number>();
    for(const item of appRecords) grouped.set(item.executableName,(grouped.get(item.executableName)??0)+item.durationSeconds);
    const rows=[...grouped].map(([name,seconds])=>({name,seconds,category:/game|youtube|netflix|steam/i.test(name)?"Non-Productive":"Productive"})).sort((a,b)=>b.seconds-a.seconds);
    const total=rows.reduce((sum,row)=>sum+row.seconds,0);
    if(rows.length>4){const rest=rows.splice(4);rows.push({name:"Others",seconds:rest.reduce((sum,row)=>sum+row.seconds,0),category:"Non-Productive"});}
    return rows.map(row=>({...row,total,category:row.category}));
  },[appRecords]);
  const websiteUsage = useMemo(()=>{
    const grouped=new Map<string,{visits:number;seconds:number}>();
    for(const item of websiteRecords){const value=grouped.get(item.domain)??{visits:0,seconds:0};value.visits++;value.seconds+=item.durationSeconds;grouped.set(item.domain,value);}
    return [...grouped].map(([name,value])=>({name,...value,category:/youtube|netflix|facebook|instagram|tiktok/i.test(name)?"Non-Productive":"Productive"})).sort((a,b)=>b.seconds-a.seconds).slice(0,5);
  },[websiteRecords]);
  const appSeconds = appUsage.reduce((sum,row)=>sum+row.seconds,0);
  const idleSeconds = report.data?.items.reduce((sum,row)=>sum+row.idleSeconds,0) ?? 0;
  const appCount = new Set(appRecords.map(row=>row.executableName)).size;
  const websiteCount = new Set(websiteRecords.map(row=>row.domain)).size;
  const activeDevice=employeeDevices.find(device=>device.presence==="ONLINE");
  const osName=activeDevice?.osName??"Device status unavailable";
  const deviceName=activeDevice?.name??employeeDevices[0]?.name??"No device assigned";
  const status=activeDevice?.employeePresence==="IDLE"?"Idle":activeDevice?.presence==="ONLINE"?"Active":"Offline";
  const screenshotRows=(screenshots.data?.items??[]).filter(item=>item.employee?.name===employeeName||deviceNames.has(item.device.name));
  const usageTotal=appUsage.reduce((sum,row)=>sum+row.seconds,0)||1;
  const timeline:string[]=[];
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
  return <section className={`ea-timeline ${large?"large":""}`}><div className="ea-panel-heading"><h2>Activity Timeline</h2></div>{segments.length?<><div className="ea-timeline-bar" role="img" aria-label="Employee activity timeline from 9 AM to 6 PM">{segments.map((segment,index)=><i key={index} className={segment}/>)}</div><div className="ea-timeline-labels">{labels.map(label=><span key={label}>{label}</span>)}</div></>:<p>No hourly timeline data is provided by the activity API yet.</p>}</section>;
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
