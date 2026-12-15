import { useMemo, useState, type ChangeEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Image, LoaderCircle, Monitor, Search, Users } from "lucide-react";
import { getScreenshots } from "./api";
import { LiveApplicationIcon } from "./LiveApplicationIcon";

type ScreenshotItem = { id:string;employee:string;employeeId:string;device:string;application:string;capturedAt:string;variant:string;imageUrl?:string };
const demoCaptures:ScreenshotItem[] = [
  { id:"demo-shot-1",employee:"Suresh Varma",employeeId:"EMP005",device:"LAP-DEV-05",application:"Visual Studio Code",capturedAt:"Jan 27, 2025, 02:10 PM",variant:"code" },
  { id:"demo-shot-2",employee:"Priya Sharma",employeeId:"EMP002",device:"LAP-DES-02",application:"Microsoft Excel",capturedAt:"Jan 27, 2025, 01:46 PM",variant:"excel" },
  { id:"demo-shot-3",employee:"Rahul Kumar",employeeId:"EMP001",device:"LAP-DEV-01",application:"Google Chrome",capturedAt:"Jan 27, 2025, 12:32 PM",variant:"chrome" },
  { id:"demo-shot-4",employee:"Akhil Reddy",employeeId:"EMP003",device:"LAP-QA-03",application:"Microsoft Teams",capturedAt:"Jan 27, 2025, 11:58 AM",variant:"teams" },
  { id:"demo-shot-5",employee:"Madhavi M",employeeId:"EMP006",device:"LAP-BUS-06",application:"Figma",capturedAt:"Jan 27, 2025, 11:20 AM",variant:"figma" },
  { id:"demo-shot-6",employee:"Lakshmi D",employeeId:"EMP008",device:"LAP-SUP-08",application:"Microsoft PowerPoint",capturedAt:"Jan 27, 2025, 10:47 AM",variant:"slides" },
  { id:"demo-shot-7",employee:"Sneha R",employeeId:"EMP004",device:"LAP-HR-04",application:"Jira",capturedAt:"Jan 27, 2025, 10:15 AM",variant:"jira" },
  { id:"demo-shot-8",employee:"Kiran N",employeeId:"EMP007",device:"LAP-INF-07",application:"YouTube",capturedAt:"Jan 27, 2025, 09:52 AM",variant:"youtube" }
];
const appOptions=["Visual Studio Code","Microsoft Excel","Google Chrome","Microsoft Teams","Figma","Microsoft PowerPoint","Jira","YouTube"];

export function ScreenshotGalleryPage() {
  const [search,setSearch]=useState("");
  const [employeeFilter,setEmployeeFilter]=useState("all");
  const [deviceFilter,setDeviceFilter]=useState("all");
  const [applicationFilter,setApplicationFilter]=useState("all");
  const [from,setFrom]=useState("2025-01-20");
  const [to,setTo]=useState("2025-01-27");
  const dateLabel=(value:string)=>value?new Date(`${value}T00:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"Select date";
  const [rowsPerPage,setRowsPerPage]=useState(8);
  const [page,setPage]=useState(1);
  const [cursorStack,setCursorStack]=useState<Array<string|null>>([null]);
  const cursor=cursorStack.at(-1)??undefined;
  const query=useQuery({queryKey:["screenshots-gallery",cursor],queryFn:()=>getScreenshots(cursor)});
  const usingDemo=!query.data?.items.length;
  const captures:ScreenshotItem[]=usingDemo?demoCaptures:(query.data?.items??[]).map(item=>({id:item.id,employee:item.employee?.name??"Unassigned",employeeId:"",device:item.device.name,application:"Captured screen",capturedAt:new Date(item.capturedAt).toLocaleString(),variant:"actual",imageUrl:item.imageUrl}));
  const employees=[...new Set(captures.map(item=>item.employee))].sort();
  const devices=[...new Set(captures.map(item=>item.device))].sort();
  const filtered=useMemo(()=>captures.filter(item=>{
    const date=item.id.startsWith("demo-")?new Date("2025-01-27T12:00:00"):new Date(item.capturedAt);
    const dateMatch=item.id.startsWith("demo-")||((!from||date>=new Date(`${from}T00:00:00`))&&(!to||date<new Date(`${to}T23:59:59`)));
    return dateMatch&&(employeeFilter==="all"||item.employee===employeeFilter)&&(deviceFilter==="all"||item.device===deviceFilter)&&(applicationFilter==="all"||item.application===applicationFilter)&&(!search||`${item.employee} ${item.employeeId} ${item.device} ${item.application}`.toLowerCase().includes(search.toLowerCase()));
  }),[captures,employeeFilter,deviceFilter,applicationFilter,search,from,to]);
  const pageCount=Math.max(1,Math.ceil((usingDemo?1248:filtered.length)/rowsPerPage));
  const visible=usingDemo?filtered.slice((page-1)*rowsPerPage,page*rowsPerPage):filtered.slice((page-1)*rowsPerPage,page*rowsPerPage);
  const todayCount=usingDemo?186:captures.filter(item=>new Date(item.capturedAt).toDateString()===new Date().toDateString()).length;
  const weekCount=usingDemo?872:captures.length;
  const employeeCount=usingDemo?18:new Set(captures.map(item=>item.employee)).size;
  const metricTotal=usingDemo?"1,248":query.data?.nextCursor?`${captures.length}+`:String(captures.length);
  const nextPage=()=>{
    if(usingDemo){setPage(value=>Math.min(pageCount,value+1));return;}
    const localPageCount=Math.max(1,Math.ceil(captures.length/rowsPerPage));
    if(page<localPageCount){setPage(value=>value+1);return;}
    if(query.data?.nextCursor){setCursorStack(stack=>[...stack,query.data!.nextCursor]);setPage(1);}
  };
  const previousPage=()=>{
    if(page>1){setPage(value=>value-1);return;}
    if(cursorStack.length>1){setCursorStack(stack=>stack.slice(0,-1));setPage(value=>Math.max(1,value-1));}
  };
  const selectFilter=(setter:(value:string)=>void)=>(event:ChangeEvent<HTMLSelectElement>)=>{setter(event.target.value);setPage(1);};
  return <main className="workguard-screenshots">
    <header className="wg-shot-heading"><h1>Screenshots</h1><p>View captured screenshots from employee devices with time, application and activity details.</p></header>
    <section className="wg-shot-metrics">{[{label:"Total Screenshots",value:metricTotal,icon:Image,tone:"blue"},{label:"Today",value:todayCount,icon:CalendarDays,tone:"green"},{label:"This Week",value:weekCount,icon:Monitor,tone:"orange"},{label:"Employees Captured",value:employeeCount,icon:Users,tone:"red"}].map(({label,value,icon:Icon,tone})=><article className={`wg-shot-metric ${tone}`} key={label}><i><Icon size={36}/></i><span><b>{label}</b><strong>{value}</strong></span></article>)}</section>
    <section className="wg-shot-toolbar"><label className="wg-shot-search"><Search size={21}/><input placeholder="Search employee..." aria-label="Search employees" value={search} onChange={event=>{setSearch(event.target.value);setPage(1);}}/></label><label className="wg-shot-filter"><b>Employee</b><select value={employeeFilter} onChange={selectFilter(setEmployeeFilter)}><option value="all">All Employees</option>{employees.map(value=><option key={value}>{value}</option>)}</select></label><label className="wg-shot-filter"><b>Device</b><select value={deviceFilter} onChange={selectFilter(setDeviceFilter)}><option value="all">All Devices</option>{devices.map(value=><option key={value}>{value}</option>)}</select></label><label className="wg-shot-filter"><b>Application</b><select value={applicationFilter} onChange={selectFilter(setApplicationFilter)}><option value="all">All Applications</option>{appOptions.map(value=><option key={value}>{value}</option>)}</select></label><label className="wg-shot-date"><b>Date Range</b><span><CalendarDays size={19}/><strong>{dateLabel(from)} - {dateLabel(to)}</strong><ChevronDown size={17}/><input aria-label="From date" type="date" value={from} onChange={event=>{setFrom(event.target.value);setPage(1);}}/><input aria-label="To date" type="date" value={to} onChange={event=>{setTo(event.target.value);setPage(1);}}/></span></label></section>
    {query.isError&&<div className="wg-shot-error">Screenshot records are unavailable. Showing the sample gallery instead.</div>}
    {query.isPending&&!query.data?<div className="wg-shot-loading"><LoaderCircle className="spin"/>Loading screenshots…</div>:<section className="wg-shot-grid">{visible.map(item=><article className="wg-shot-card" key={item.id}><a className="wg-shot-preview-link" href={item.imageUrl??"#"} target={item.imageUrl?"_blank":undefined} rel="noreferrer" aria-label={`Open screenshot for ${item.employee}`} onClick={event=>{if(!item.imageUrl)event.preventDefault();}}>{item.imageUrl?<img className="wg-shot-image" src={item.imageUrl} loading="lazy" alt={`Screen capture from ${item.employee}`}/>:<DemoScreen variant={item.variant}/>}<span className="wg-shot-open"><ExternalLink size={21}/></span></a><footer className="wg-shot-meta"><i className="wg-shot-avatar">{item.employee.split(" ").map(part=>part[0]).slice(0,2).join("")}</i><span className="wg-shot-employee"><b>{item.employee}</b><small>{item.employeeId||item.device}</small></span><span className="wg-shot-app"><LiveApplicationIcon name={item.application}/><b>{item.application.replace("Microsoft ","").replace("Google ","").replace("Visual Studio Code","VS Code")}</b></span><time><CalendarDays size={14}/>{item.capturedAt}</time></footer></article>)}</section>}
    {!visible.length&&!query.isPending&&<div className="wg-shot-empty"><Image size={27}/><strong>No screenshots match those filters.</strong></div>}
    <footer className="wg-shot-pagination"><span>Showing {filtered.length?(page-1)*rowsPerPage+1:0} to {Math.min(page*rowsPerPage,filtered.length)} of {usingDemo&&!search&&employeeFilter==="all"&&deviceFilter==="all"&&applicationFilter==="all"?"1,248":filtered.length} screenshots</span><div><label>Rows per page:<select value={rowsPerPage} onChange={event=>{setRowsPerPage(Number(event.target.value));setPage(1);}}><option>8</option><option>12</option><option>20</option></select></label><button aria-label="Previous page" disabled={page===1&&cursorStack.length===1} onClick={previousPage}><ChevronLeft size={20}/></button>{(usingDemo?[1,2,3]:[1,2,3].filter(value=>value<=Math.max(1,Math.ceil(filtered.length/rowsPerPage)))).map(value=><button key={value} className={page===value?"current":""} onClick={()=>setPage(value)}>{value}</button>)}{usingDemo&&<span className="wg-shot-ellipsis">…</span>}{usingDemo&&<button onClick={()=>setPage(pageCount)}>{pageCount}</button>}<button aria-label="Next page" disabled={!usingDemo&&!query.data?.nextCursor&&page>=Math.ceil(captures.length/rowsPerPage)} onClick={nextPage}><ChevronRight size={20}/></button></div></footer>
  </main>;
}

function DemoScreen({variant}:{variant:string}) {
  if(variant==="code")return <div className="shot-screen shot-code"><div className="shot-topbar"><i/><i/><i/><span>WorkGuard Agent - main.tsx</span></div><div className="shot-editor"><aside>EXPLORER<br/>SRC<br/>components<br/>pages<br/>dashboard<br/>main.tsx<br/>package.json</aside><div className="shot-code-lines">{Array.from({length:11},(_,i)=><span key={i}><b>{i+1}</b><i style={{width:`${25+(i*17)%60}%`}}/></span>)}</div></div><div className="shot-taskbar"/></div>;
  if(variant==="excel")return <div className="shot-screen shot-excel"><div className="shot-appbar">Excel <span>Home&nbsp; Insert&nbsp; Page Layout&nbsp; Formulas</span></div><div className="shot-sheet">{Array.from({length:7},(_,row)=><div key={row}>{Array.from({length:7},(_,col)=><i key={col} className={row===0||col===0?"head":""}>{row===0?String.fromCharCode(65+col):row===1&&col===1?"Name":row===1&&col===2?"Hours":""}</i>)}</div>)}<strong>Usage chart</strong></div></div>;
  if(variant==="chrome")return <div className="shot-screen shot-chrome"><div className="shot-browserbar">O&nbsp; O&nbsp; O <span>google.com</span></div><strong>Google</strong><i>Search the web</i><div>Apps&nbsp;&nbsp; Images&nbsp;&nbsp; Maps&nbsp;&nbsp; News</div></div>;
  if(variant==="teams")return <div className="shot-screen shot-teams"><div className="shot-teams-side">Activity<br/>Chat<br/>Teams<br/>Calendar</div><div className="shot-call-grid">{["HA","RK","PS","SV"].map(v=><i key={v}>{v}</i>)}</div><div className="shot-call-controls">Call controls</div></div>;
  if(variant==="figma")return <div className="shot-screen shot-figma"><aside>Layers<br/>Frame 1<br/>Button<br/>Header</aside><div><strong>Sign in</strong><i/><i/><b>Continue</b></div></div>;
  if(variant==="slides")return <div className="shot-screen shot-slides"><aside>Slide 1<br/>Slide 2<br/>Slide 3</aside><div><b>Project Status Update</b><span>Q1 TEAM REVIEW</span></div></div>;
  if(variant==="jira")return <div className="shot-screen shot-jira"><div>Jira&nbsp;&nbsp; Projects&nbsp;&nbsp; Filters&nbsp;&nbsp; Dashboards</div><section>{["To Do","In Progress","Done"].map(value=><article key={value}><b>{value}</b><i/><i/><i/></article>)}</section></div>;
  return <div className="shot-screen shot-youtube"><div>YouTube&nbsp;&nbsp;<span>Search</span></div><section><b>PLAY</b><aside><i/><i/><i/></aside></section><small>Mountain view - relaxing video</small></div>;
}