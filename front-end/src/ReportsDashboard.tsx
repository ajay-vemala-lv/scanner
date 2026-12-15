import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, AppWindow, BarChart3, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Download, Eye, Globe2, Layers3, LoaderCircle, Monitor, Shield } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getActivityReport, getApplicationActivity, getBrowserActivity, getDepartments, getDevices, getEmployees } from "./api";
import { LiveApplicationIcon } from "./LiveApplicationIcon";

const reportTabs=["Overview","Activity","Application","Website","Device","Policy","Export History"] as const;
type ReportTab=typeof reportTabs[number];
const demoTrend=[{day:"Jan 20",productive:68,idle:8},{day:"Jan 21",productive:70,idle:8},{day:"Jan 22",productive:75,idle:8},{day:"Jan 23",productive:68,idle:14},{day:"Jan 24",productive:75,idle:8},{day:"Jan 25",productive:75,idle:8},{day:"Jan 26",productive:68,idle:14},{day:"Jan 27",productive:75,idle:8}];
const demoApps=[{name:"Visual Studio Code",percent:32,time:"2h 14m",value:32,color:"#1764f5"},{name:"Google Chrome",percent:28,time:"1h 56m",value:28,color:"#20c66b"},{name:"Microsoft Teams",percent:12,time:"42m",value:12,color:"#a64ef5"},{name:"Figma",percent:8,time:"28m",value:8,color:"#ff9d00"},{name:"Others",percent:20,time:"1h 24m",value:20,color:"#a7afc0"}];
const demoSites=[{name:"github.com",time:"2h 14m",percent:82},{name:"figma.com",time:"1h 56m",percent:64},{name:"teams.microsoft.com",time:"42m",percent:34},{name:"jira.company.com",time:"28m",percent:19},{name:"youtube.com",time:"16m",percent:10}];
const reportTypes=[{name:"Employee Activity Report",description:"Detailed activity summary of all employees.",icon:BarChart3,tab:"Activity" as ReportTab},{name:"Application Usage Report",description:"Time spent on applications with usage breakdown.",icon:AppWindow,tab:"Application" as ReportTab},{name:"Website Usage Report",description:"Websites visited and time spent.",icon:Globe2,tab:"Website" as ReportTab},{name:"Policy Violation Report",description:"List of policy violations and restricted access attempts.",icon:Shield,tab:"Policy" as ReportTab},{name:"Device Report",description:"Device status, activity and last seen details.",icon:Monitor,tab:"Device" as ReportTab}];
const COLORS=["#1764f5","#20c66b","#a64ef5","#ff9d00","#a7afc0"];
const duration=(seconds:number)=>`${Math.floor(seconds/3600)}h ${String(Math.floor((seconds%3600)/60)).padStart(2,"0")}m`;
const csvCell=(value:unknown)=>`"${String(value??"").replaceAll('"','""')}"`;

export function ReportsDashboard(){
  const today=new Date().toISOString().slice(0,10);
  const weekAgo=new Date(Date.now()-6*86_400_000).toISOString().slice(0,10);
  const [from,setFrom]=useState("2025-01-20");
  const [to,setTo]=useState("2025-01-27");
  const [department,setDepartment]=useState("");
  const [employee,setEmployee]=useState("");
  const [device,setDevice]=useState("");
  const [tab,setTab]=useState<ReportTab>("Overview");
  const [page,setPage]=useState(1);
  const [exporting,setExporting]=useState(false);
  const [exportError,setExportError]=useState("");
  const [fromDirty,setFromDirty]=useState(false);
  const [toDirty,setToDirty]=useState(false);
  const effectiveFrom=fromDirty?from:weekAgo;
  const effectiveTo=toDirty?to:today;
  const fromIso=effectiveFrom?new Date(`${effectiveFrom}T00:00:00.000Z`).toISOString():"";
  const toIso=effectiveTo?new Date(new Date(`${effectiveTo}T00:00:00.000Z`).getTime()+86_400_000).toISOString():"";
  const search=employee||device||"";
  const params={from:fromIso,to:toIso,search:search||undefined,departmentId:department||undefined,page,limit:100};
  const report=useQuery({queryKey:["reports-overview",params],queryFn:()=>getActivityReport(params),enabled:Boolean(fromIso&&toIso&&effectiveFrom<=effectiveTo)});
  const departments=useQuery({queryKey:["departments"],queryFn:getDepartments});
  const employees=useQuery({queryKey:["employees","",undefined],queryFn:()=>getEmployees()});
  const devices=useQuery({queryKey:["devices","",undefined],queryFn:()=>getDevices()});
  const appActivity=useQuery({queryKey:["reports-apps",fromIso,toIso],queryFn:()=>getApplicationActivity("",undefined,undefined,{from:fromIso,to:toIso})});
  const webActivity=useQuery({queryKey:["reports-websites",fromIso,toIso],queryFn:()=>getBrowserActivity("",undefined,{from:fromIso,to:toIso})});
  const rows=report.data?.items??[];
  const demoMode=!rows.length;
  const totals=useMemo(()=>rows.reduce((acc,row)=>({active:acc.active+row.activeSeconds,idle:acc.idle+row.idleSeconds}),{active:0,idle:0}),[rows]);
  const appRows=useMemo(()=>{const grouped=new Map<string,number>();for(const item of appActivity.data?.items??[])grouped.set(item.executableName,(grouped.get(item.executableName)??0)+item.durationSeconds);return [...grouped].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name,seconds],index)=>({name,time:duration(seconds),percent:0,value:seconds,color:COLORS[index%COLORS.length]}));},[appActivity.data]);
  const siteRows=useMemo(()=>{const grouped=new Map<string,number>();for(const item of webActivity.data?.items??[])grouped.set(item.domain,(grouped.get(item.domain)??0)+item.durationSeconds);const max=Math.max(1,...grouped.values());return [...grouped].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([name,seconds])=>({name,time:duration(seconds),percent:Math.round(seconds/max*100)}));},[webActivity.data]);
  const trend=demoMode?demoTrend:[...new Set(rows.map(row=>row.date))].sort().slice(-8).map(day=>{const daily=rows.filter(row=>row.date===day).reduce((acc,row)=>({active:acc.active+row.activeSeconds,idle:acc.idle+row.idleSeconds}),{active:0,idle:0});const total=daily.active+daily.idle;return {day:new Date(`${day}T00:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric"}),productive:total?Math.round(daily.active/total*100):0,idle:total?Math.round(daily.idle/total*100):0};});
  const productiveTime=demoMode?"126h 14m":duration(totals.active);
  const idleTime=demoMode?"16h 22m":duration(totals.idle);
  const totalActive=demoMode?"142h 36m":duration(totals.active+totals.idle);
  const violations=demoMode?14:0;
  const appData=appRows.length?appRows:demoApps;
  const websiteData=siteRows.length?siteRows:demoSites;
  const generatedAt=new Date().toLocaleString("en-US",{month:"short",day:"numeric",year:"numeric",hour:"2-digit",minute:"2-digit"});
  const dateLabel=(value:string)=>new Date(`${value}T00:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
  async function exportCsv(){
    setExporting(true);setExportError("");
    try{const first=await getActivityReport({...params,page:1,limit:100});const all=[...first.items];for(let next=2;next<=first.totalPages;next++)all.push(...(await getActivityReport({...params,page:next,limit:100})).items);const fields=["date","name","email","department","device","activeSeconds","idleSeconds"] as const;const csv=[fields.join(","),...all.map(row=>fields.map(field=>csvCell(row[field])).join(","))].join("\r\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download=`workguard-activity-report-${effectiveFrom}-to-${effectiveTo}.csv`;link.click();URL.revokeObjectURL(url);}catch(error){setExportError(error instanceof Error?error.message:"Unable to export the report");}finally{setExporting(false);}
  }
  const showReport=(tabName:ReportTab)=>setTab(tabName);
  const activityRows=demoMode?reportTypes.map((item,index)=>({name:item.name,description:item.description,generated:`Jan 27, 2025, ${["02:15","02:10","02:08","01:58","01:50"][index%5]} PM`,icon:item.icon,tab:item.tab})):reportTypes.map(item=>({name:item.name,description:item.description,generated:generatedAt,icon:item.icon,tab:item.tab}));
  return <main className="workguard-reports">
    <header className="wgrpt-heading"><h1>Reports</h1><p>Generate and download detailed reports on employee activity, device usage and policy compliance.</p></header>
    <nav className="wgrpt-tabs">{reportTabs.map((name,index)=>{const Icon=[Layers3,Activity,AppWindow,Globe2,Monitor,Shield,CalendarDays][index];return <button key={name} className={tab===name?"active":""} onClick={()=>{setTab(name);setPage(1);}}><Icon size={21}/>{name}</button>;})}</nav>
    <section className="wgrpt-filters"><label className="wgrpt-date"><span><CalendarDays size={20}/><strong>{dateLabel(from)} - {dateLabel(to)}</strong><ChevronDown size={17}/><input type="date" aria-label="From date" value={from} onChange={event=>{setFrom(event.target.value);setFromDirty(true);setPage(1);}}/><input type="date" aria-label="To date" value={to} onChange={event=>{setTo(event.target.value);setToDirty(true);setPage(1);}}/></span></label><label><b>Department</b><select value={department} onChange={event=>{setDepartment(event.target.value);setPage(1);}}><option value="">All Departments</option>{departments.data?.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label><b>Employee</b><select value={employee} onChange={event=>{setEmployee(event.target.value);setDevice("");setPage(1);}}><option value="">All Employees</option>{employees.data?.items.map(item=><option key={item.id} value={item.name}>{item.name}</option>)}</select></label><label><b>Device</b><select value={device} onChange={event=>{setDevice(event.target.value);setEmployee("");setPage(1);}}><option value="">All Devices</option>{devices.data?.items.map(item=><option key={item.id} value={item.name}>{item.name}</option>)}</select></label><button className="wgrpt-export" onClick={()=>void exportCsv()} disabled={exporting||!fromIso||!toIso||effectiveFrom>effectiveTo}>{exporting?<LoaderCircle className="spin" size={18}/>:<Download size={19}/>}Export Report</button></section>
    {exportError&&<div className="wgrpt-error">{exportError}</div>}
    <section className="wgrpt-stats">{[{name:"Total Active Time",value:totalActive,trend:"↑ 18%",tone:"blue",icon:Activity},{name:"Productive Time",value:productiveTime,trend:"↑ 21%",tone:"green",icon:Monitor},{name:"Idle Time",value:idleTime,trend:"↓ 8%",tone:"orange",icon:Layers3},{name:"Policy Violations",value:violations,trend:"↑ 27%",tone:"red",icon:Shield}].map(({name,value,trend,tone,icon:Icon})=><article className={`wgrpt-stat ${tone}`} key={name}><i><Icon size={34}/></i><span><b>{name}</b><strong>{value}</strong></span><em>{trend}</em></article>)}</section>
    <section className="wgrpt-charts"><article className="wgrpt-panel wgrpt-trend"><h2>{tab==="Overview"?"Productivity Trend":`${tab} Trend`}</h2><div className="wgrpt-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend} margin={{top:12,right:14,left:0,bottom:0}}><defs><linearGradient id="prodFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1cc568" stopOpacity={.26}/><stop offset="100%" stopColor="#1cc568" stopOpacity={.03}/></linearGradient><linearGradient id="idleFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1764ff" stopOpacity={.2}/><stop offset="100%" stopColor="#1764ff" stopOpacity={.02}/></linearGradient></defs><CartesianGrid stroke="#e7edf6" vertical={false}/><XAxis dataKey="day" tick={{fontSize:11,fill:"#263957"}} axisLine={false} tickLine={false}/><YAxis domain={[0,100]} ticks={[0,20,40,60,80,100]} tickFormatter={value=>`${value}%`} tick={{fontSize:11,fill:"#263957"}} axisLine={false} tickLine={false} width={42}/><Tooltip formatter={(value)=>`${value}%`}/><Area type="monotone" dataKey="productive" stroke="#14bd56" strokeWidth={2.5} fill="url(#prodFill)" dot={{r:3,fill:"#fff",stroke:"#14bd56",strokeWidth:2}}/><Area type="monotone" dataKey="idle" stroke="#1764ff" strokeWidth={2.5} fill="url(#idleFill)" dot={{r:3,fill:"#fff",stroke:"#1764ff",strokeWidth:2}}/></AreaChart></ResponsiveContainer></div><div className="wgrpt-legend"><span><i className="productive"/>Productive</span><span><i className="idle"/>Idle</span></div></article>
      <article className="wgrpt-panel wgrpt-apps"><h2>{tab==="Application"?"Application Usage":"Application Usage"}</h2><div className="wgrpt-app-content"><div className="wgrpt-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={appData} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="91%" paddingAngle={1}>{appData.map((entry,index)=><Cell key={`${entry.name}-${index}`} fill={entry.color??COLORS[index%COLORS.length]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer><strong>{totalActive}<small>Total Usage</small></strong></div><div className="wgrpt-app-legend">{appData.map((item,index)=><div key={item.name}><LiveApplicationIcon name={item.name}/><span>{item.name}</span><b>{item.percent||Math.round(item.value/Math.max(1,appData.reduce((sum,row)=>sum+row.value,0))*100)}%</b></div>)}</div></div></article>
      <article className="wgrpt-panel wgrpt-sites"><h2>{tab==="Website"?"Website Usage":"Website Usage"}</h2><div className="wgrpt-site-list">{websiteData.map(item=><div key={item.name}><span>{item.name}</span><i><b style={{width:`${item.percent}%`}}/></i><strong>{item.time}</strong></div>)}</div></article></section>
    <section className="wgrpt-reports-table"><h2>{tab==="Export History"?"Export History":"Available Reports"}</h2><div className="wgrpt-table-scroll"><table><thead><tr><th>Report Name</th><th>Description</th><th>Generated On</th><th>Actions</th></tr></thead><tbody>{activityRows.map(({name,description,generated,icon:Icon,tab:reportTab})=><tr key={name}><td><strong><Icon size={23}/>{name}</strong></td><td>{description}</td><td>{generated}</td><td><div><button onClick={()=>void exportCsv()} disabled={exporting}><Download size={16}/>Download</button><button onClick={()=>showReport(reportTab)}><Eye size={17}/>View</button></div></td></tr>)}</tbody></table></div><footer><span>{demoMode?"Showing 1 to 5 of 5 reports":`Showing 1 to ${rows.length} of ${report.data?.total??rows.length} report records`}</span><div><button disabled={page===1} onClick={()=>setPage(value=>Math.max(1,value-1))}><ChevronLeft size={18}/></button><button className="current">{page}</button><button onClick={()=>setPage(value=>value+1)}><ChevronRight size={18}/></button></div></footer></section>
    {report.isError&&<div className="wgrpt-error">Activity report data is unavailable. Showing sample report overview.</div>}
  </main>;
}

export default ReportsDashboard;
