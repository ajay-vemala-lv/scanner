import { useMemo, useState, type ChangeEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Image, LoaderCircle, Monitor, Search, Users } from "lucide-react";
import { getScreenshots } from "./api";
import { LiveApplicationIcon } from "./LiveApplicationIcon";

type ScreenshotItem = { id:string;employee:string;employeeId:string;device:string;application:string;capturedAt:string;variant:string;imageUrl?:string };
const appOptions=["Captured screen"];

export function ScreenshotGalleryPage() {
  const [search,setSearch]=useState("");
  const [employeeFilter,setEmployeeFilter]=useState("all");
  const [deviceFilter,setDeviceFilter]=useState("all");
  const [applicationFilter,setApplicationFilter]=useState("all");
  const [from,setFrom]=useState(() => new Date(Date.now()-6*86_400_000).toISOString().slice(0,10));
  const [to,setTo]=useState(() => new Date().toISOString().slice(0,10));
  const dateLabel=(value:string)=>value?new Date(`${value}T00:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"Select date";
  const [rowsPerPage,setRowsPerPage]=useState(8);
  const [page,setPage]=useState(1);
  const [cursorStack,setCursorStack]=useState<Array<string|null>>([null]);
  const cursor=cursorStack.at(-1)??undefined;
  const query=useQuery({queryKey:["screenshots-gallery",cursor],queryFn:()=>getScreenshots(cursor)});
  const captures:ScreenshotItem[]=(query.data?.items??[]).map(item=>({id:item.id,employee:item.employee?.name??"Unassigned",employeeId:"",device:item.device.name,application:"Captured screen",capturedAt:new Date(item.capturedAt).toLocaleString(),variant:"actual",imageUrl:item.imageUrl}));
  const employees=[...new Set(captures.map(item=>item.employee))].sort();
  const devices=[...new Set(captures.map(item=>item.device))].sort();
  const filtered=useMemo(()=>captures.filter(item=>{
    const date=new Date(item.capturedAt);
    const dateMatch=(!from||date>=new Date(`${from}T00:00:00`))&&(!to||date<new Date(`${to}T23:59:59`));
    return dateMatch&&(employeeFilter==="all"||item.employee===employeeFilter)&&(deviceFilter==="all"||item.device===deviceFilter)&&(applicationFilter==="all"||item.application===applicationFilter)&&(!search||`${item.employee} ${item.employeeId} ${item.device} ${item.application}`.toLowerCase().includes(search.toLowerCase()));
  }),[captures,employeeFilter,deviceFilter,applicationFilter,search,from,to]);
  const visible=filtered.slice((page-1)*rowsPerPage,page*rowsPerPage);
  const todayCount=captures.filter(item=>new Date(item.capturedAt).toDateString()===new Date().toDateString()).length;
  const weekCount=captures.length;
  const employeeCount=new Set(captures.map(item=>item.employee)).size;
  const metricTotal=query.data?.nextCursor?`${captures.length}+`:String(captures.length);
  const nextPage=()=>{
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
    {query.isError&&<div className="wg-shot-error">{query.error instanceof Error ? query.error.message : "Screenshot records are unavailable."}</div>}
    {query.isPending&&!query.data?<div className="wg-shot-loading"><LoaderCircle className="spin"/>Loading screenshots…</div>:<section className="wg-shot-grid">{visible.map(item=><article className="wg-shot-card" key={item.id}><a className="wg-shot-preview-link" href={item.imageUrl??"#"} target={item.imageUrl?"_blank":undefined} rel="noreferrer" aria-label={`Open screenshot for ${item.employee}`} onClick={event=>{if(!item.imageUrl)event.preventDefault();}}><img className="wg-shot-image" src={item.imageUrl} loading="lazy" alt={`Screen capture from ${item.employee}`}/><span className="wg-shot-open"><ExternalLink size={21}/></span></a><footer className="wg-shot-meta"><i className="wg-shot-avatar">{item.employee.split(" ").map(part=>part[0]).slice(0,2).join("")}</i><span className="wg-shot-employee"><b>{item.employee}</b><small>{item.employeeId||item.device}</small></span><span className="wg-shot-app"><LiveApplicationIcon name={item.application}/><b>{item.application.replace("Microsoft ","").replace("Google ","").replace("Visual Studio Code","VS Code")}</b></span><time><CalendarDays size={14}/>{item.capturedAt}</time></footer></article>)}</section>}
    {!visible.length&&!query.isPending&&<div className="wg-shot-empty"><Image size={27}/><strong>No screenshots match those filters.</strong></div>}
    <footer className="wg-shot-pagination"><span>Showing {filtered.length?(page-1)*rowsPerPage+1:0} to {Math.min(page*rowsPerPage,filtered.length)} of {query.data?.nextCursor?`${filtered.length}+`:filtered.length} screenshots</span><div><label>Rows per page:<select value={rowsPerPage} onChange={event=>{setRowsPerPage(Number(event.target.value));setPage(1);}}><option>8</option><option>12</option><option>20</option></select></label><button aria-label="Previous page" disabled={page===1&&cursorStack.length===1} onClick={previousPage}><ChevronLeft size={20}/></button>{([1,2,3].filter(value=>value<=Math.max(1,Math.ceil(filtered.length/rowsPerPage)))).map(value=><button key={value} className={page===value?"current":""} onClick={()=>setPage(value)}>{value}</button>)}<button aria-label="Next page" disabled={!query.data?.nextCursor&&page>=Math.ceil(captures.length/rowsPerPage)} onClick={nextPage}><ChevronRight size={20}/></button></div></footer>
  </main>;
}
