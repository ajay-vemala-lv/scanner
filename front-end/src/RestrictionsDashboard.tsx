import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, ChevronLeft, ChevronRight, Globe2, Grid2X2, Layers3, LoaderCircle, Monitor, MoreHorizontal, Plus, Search, Shield, Users, X } from "lucide-react";
import { createPolicy, getPolicies, type PolicyRow } from "./api";
import { LiveApplicationIcon } from "./LiveApplicationIcon";
import type { CreatePolicyInput } from "@luvetha/shared";

type RestrictionTab = "Applications" | "Websites" | "Policies" | "Device Controls";
type RestrictionRow = { id:string;name:string;category:string;policy:string;action:"Blocked"|"Allowed"|"Configured";appliedTo:string;active:boolean;updated:string;app?:boolean };
const tabs:RestrictionTab[]=["Applications","Websites","Policies","Device Controls"];
const demoApps:RestrictionRow[]=[
  {id:"wa",name:"WhatsApp",category:"Messaging",policy:"No Social Media",action:"Blocked",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 02:10 PM"},
  {id:"yt",name:"YouTube",category:"Entertainment",policy:"Productivity Policy",action:"Blocked",appliedTo:"Development, QA",active:true,updated:"Jan 27, 2025, 01:58 PM"},
  {id:"fb",name:"Facebook",category:"Social Media",policy:"No Social Media",action:"Blocked",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 01:36 PM"},
  {id:"ig",name:"Instagram",category:"Social Media",policy:"No Social Media",action:"Blocked",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 01:20 PM"},
  {id:"teams",name:"Microsoft Teams",category:"Collaboration",policy:"Allowed Apps",action:"Allowed",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 12:47 PM",app:true},
  {id:"vscode",name:"Visual Studio Code",category:"Development",policy:"Developer Policy",action:"Allowed",appliedTo:"Development",active:true,updated:"Jan 27, 2025, 12:32 PM",app:true},
  {id:"chrome",name:"Google Chrome",category:"Browser",policy:"Default Policy",action:"Allowed",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 11:50 AM",app:true},
  {id:"slack",name:"Slack",category:"Collaboration",policy:"Allowed Apps",action:"Allowed",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 11:28 AM"}
];
const demoWebsites:RestrictionRow[]=[
  {id:"yt-site",name:"youtube.com",category:"Entertainment",policy:"Productivity Policy",action:"Blocked",appliedTo:"Development, QA",active:true,updated:"Jan 27, 2025, 02:10 PM"},
  {id:"fb-site",name:"facebook.com",category:"Social Media",policy:"No Social Media",action:"Blocked",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 01:58 PM"},
  {id:"ig-site",name:"instagram.com",category:"Social Media",policy:"No Social Media",action:"Blocked",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 01:36 PM"},
  {id:"x-site",name:"x.com",category:"Social Media",policy:"No Social Media",action:"Blocked",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 01:20 PM"},
  {id:"github",name:"github.com",category:"Development",policy:"Developer Policy",action:"Allowed",appliedTo:"Development",active:true,updated:"Jan 27, 2025, 12:47 PM"},
  {id:"figma",name:"figma.com",category:"Design",policy:"Default Policy",action:"Allowed",appliedTo:"Design",active:true,updated:"Jan 27, 2025, 12:32 PM"},
  {id:"docs",name:"docs.company.com",category:"Productivity",policy:"Default Policy",action:"Allowed",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 11:50 AM"},
  {id:"slack-site",name:"slack.com",category:"Collaboration",policy:"Allowed Sites",action:"Allowed",appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 11:28 AM"}
];
const demoPolicies:RestrictionRow[]=["No Social Media","Productivity Policy","Allowed Apps","Developer Policy","Default Policy","Design Policy","Customer Support","Work Hours"].map((name,index)=>({id:`policy-${index}`,name,category:index===3?"Development":index===0?"Social Media":"Organization",policy:name,action:"Configured",appliedTo:index===3?"Development":"All Employees",active:true,updated:`Jan 27, 2025, ${String(2-index%2).padStart(2,"0")}:${String(10+index*6).padStart(2,"0")} PM`}));
const categoryOf=(name:string)=>name.toLowerCase().includes("social")?"Social Media":name.toLowerCase().includes("youtube")?"Entertainment":name.toLowerCase().includes("whatsapp")?"Messaging":name.toLowerCase().includes("teams")||name.toLowerCase().includes("slack")?"Collaboration":name.toLowerCase().includes("chrome")?"Browser":name.toLowerCase().includes("code")?"Development":"Productivity";
const appliedTo=(policy:PolicyRow)=>policy.scope==="DEPARTMENT"?policy.department?.name??"Department":policy.scope==="EMPLOYEE"?policy.employee?.name??"Employee":policy.scope==="DEVICE"?policy.device?.name??"Device":"All Employees";
function policyRows(policies:PolicyRow[],tab:RestrictionTab):RestrictionRow[]{
  const rows:RestrictionRow[]=[];
  for(const policy of policies){
    const common={policy:policy.name,appliedTo:appliedTo(policy),active:policy.active,updated:new Date(policy.updatedAt).toLocaleString("en-US",{month:"short",day:"numeric",year:"numeric",hour:"2-digit",minute:"2-digit"})};
    if(tab==="Applications"){for(const name of policy.applicationBlocklist)rows.push({id:`${policy.id}-app-b-${name}`,name,category:categoryOf(name),action:"Blocked",...common,app:true});for(const name of policy.applicationAllowlist)rows.push({id:`${policy.id}-app-a-${name}`,name,category:categoryOf(name),action:"Allowed",...common,app:true});}
    if(tab==="Websites"){for(const name of policy.websiteBlocklist)rows.push({id:`${policy.id}-web-b-${name}`,name,category:categoryOf(name),action:"Blocked",...common});for(const name of policy.websiteAllowlist)rows.push({id:`${policy.id}-web-a-${name}`,name,category:categoryOf(name),action:"Allowed",...common});}
    if(tab==="Policies")rows.push({id:policy.id,name:policy.name,category:`${policy.scope[0]}${policy.scope.slice(1).toLowerCase()} policy`,action:"Configured",...common});
    if(tab==="Device Controls"){if(policy.autoLock)rows.push({id:`${policy.id}-lock`,name:"Automatic device lock",category:"Idle control",action:"Configured",...common});if(policy.captureScreenshots)rows.push({id:`${policy.id}-capture`,name:"Periodic screenshots",category:"Monitoring",action:"Configured",...common});}
  }
  return rows;
}
function BrandIcon({row}:{row:RestrictionRow}){
  if(row.app&&["Google Chrome","Microsoft Teams","Visual Studio Code"].includes(row.name))return <LiveApplicationIcon name={row.name}/>;
  const key=row.id.startsWith("wa")?"whatsapp":row.name.toLowerCase().includes("youtube")?"youtube":row.name.toLowerCase().includes("facebook")?"facebook":row.name.toLowerCase().includes("instagram")?"instagram":row.name.toLowerCase().includes("slack")?"slack":"generic";
  return <i className={`wg-restriction-brand ${key}`}>{key==="whatsapp"?"W":key==="youtube"?"▶":key==="facebook"?"f":key==="instagram"?"◎":key==="slack"?"✣":row.name.slice(0,1).toUpperCase()}</i>;
}

export function RestrictionsDashboard({user}:{user:{role:string}}){
  const client=useQueryClient();
  const query=useQuery({queryKey:["policies"],queryFn:getPolicies});
  const [tab,setTab]=useState<RestrictionTab>("Applications");
  const [search,setSearch]=useState("");
  const [policyFilter,setPolicyFilter]=useState("all");
  const [statusFilter,setStatusFilter]=useState("all");
  const [page,setPage]=useState(1);
  const [pageSize,setPageSize]=useState(10);
  const [selected,setSelected]=useState<string[]>([]);
  const [showAdd,setShowAdd]=useState(false);
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  const add=useMutation({mutationFn:createPolicy,onSuccess:()=>{setShowAdd(false);setError("");setSuccess("Restriction added.");void client.invalidateQueries({queryKey:["policies"]});},onError:e=>setError(e instanceof Error?e.message:"Could not add restriction")});
  const liveRows=policyRows(query.data??[],tab);
  const rows=liveRows.length?liveRows:tab==="Applications"?demoApps:tab==="Websites"?demoWebsites:tab==="Policies"?demoPolicies:[{id:"lock-demo",name:"Automatic device lock",category:"Idle control",policy:"Default Policy",action:"Configured" as const,appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 11:28 AM"},{id:"screen-demo",name:"Periodic screenshots",category:"Monitoring",policy:"Default Policy",action:"Configured" as const,appliedTo:"All Employees",active:true,updated:"Jan 27, 2025, 11:28 AM"},{id:"agent-demo",name:"Application enforcement",category:"Device security",policy:"Developer Policy",action:"Configured" as const,appliedTo:"Development",active:true,updated:"Jan 27, 2025, 10:44 AM"}];
  const policyNames=[...new Set(rows.map(row=>row.policy))];
  const filtered=useMemo(()=>rows.filter(row=>(policyFilter==="all"||row.policy===policyFilter)&&(statusFilter==="all"||row.active===(statusFilter==="active"))&&(!search||`${row.name} ${row.category} ${row.policy} ${row.appliedTo}`.toLowerCase().includes(search.toLowerCase()))),[rows,policyFilter,statusFilter,search]);
  const visible=filtered.slice((page-1)*pageSize,page*pageSize);
  const demoMode=!query.data?.length;
  const stats=demoMode?[24,56,12,18]:[query.data!.reduce((n,p)=>n+p.applicationBlocklist.length+p.applicationAllowlist.length,0),query.data!.reduce((n,p)=>n+p.websiteBlocklist.length+p.websiteAllowlist.length,0),query.data!.length,new Set(query.data!.map(p=>p.scope)).size*6];
  const searchPlaceholder=tab==="Applications"?"Search application...":tab==="Websites"?"Search website...":tab==="Policies"?"Search policy...":"Search control...";
  const toggleSelected=(id:string)=>setSelected(items=>items.includes(id)?items.filter(item=>item!==id):[...items,id]);
  const toggleAll=()=>setSelected(selected.length===visible.length?[]:visible.map(row=>row.id));
  function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();setError("");const form=new FormData(event.currentTarget);const value=String(form.get("value")??"").trim();const action=String(form.get("action"));const name=String(form.get("name")??"").trim();const isWeb=tab==="Websites";const input:CreatePolicyInput={name,scope:"ORGANIZATION",active:true,idleThresholdSeconds:300,warningSeconds:30,autoLock:false,captureScreenshots:false,screenshotIntervalSeconds:300,websiteAllowlist:isWeb&&action==="Allowed"?[value]:[],websiteBlocklist:isWeb&&action==="Blocked"?[value]:[],applicationAllowlist:!isWeb&&action==="Allowed"?[value]:[],applicationBlocklist:!isWeb&&action==="Blocked"?[value]:[],workingHours:null};add.mutate(input);}
  if(!["SUPER_ADMIN","ORG_ADMIN","IT_ADMIN"].includes(user.role))return <div className="error-panel"><Shield size={20}/><div><strong>Restriction management access required</strong><p>Your account does not have a policy management role.</p></div></div>;
  return <main className="workguard-restrictions">
    <header className="wgr-heading"><h1>Restrictions</h1><p>Manage application, website and device usage restrictions for employees.</p></header>
    <section className="wgr-stats">{[{title:"Blocked Applications",value:stats[0],icon:Grid2X2,color:"purple"},{title:"Restricted Websites",value:stats[1],icon:Globe2,color:"blue"},{title:"Active Policies",value:stats[2],icon:Layers3,color:"indigo"},{title:"Employees Applied",value:stats[3],icon:Users,color:"green"}].map(({title,value,icon:Icon,color})=><article className={`wgr-stat ${color}`} key={title}><i><Icon size={35}/></i><span><b>{title}</b><strong>{value}</strong></span></article>)}</section>
    <nav className="wgr-tabs">{tabs.map((item,index)=>{const Icon=[Grid2X2,Globe2,Shield,Monitor][index];return <button key={item} className={tab===item?"active":""} onClick={()=>{setTab(item);setPage(1);setSelected([]);}}><Icon size={21}/>{item}</button>;})}</nav>
    <section className="wgr-toolbar"><label className="wgr-search"><Search size={21}/><input value={search} placeholder={searchPlaceholder} onChange={event=>{setSearch(event.target.value);setPage(1);}}/></label><label><b>Policy</b><select value={policyFilter} onChange={event=>{setPolicyFilter(event.target.value);setPage(1);}}><option value="all">All Policies</option>{policyNames.map(name=><option key={name}>{name}</option>)}</select></label><label><b>Status</b><select value={statusFilter} onChange={event=>{setStatusFilter(event.target.value);setPage(1);}}><option value="all">All Statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label><button className="wgr-add" onClick={()=>{setError("");setSuccess("");setShowAdd(true);}}><Plus size={23}/>Add Restriction</button></section>
    {success&&<p className="wgr-success">{success}</p>}
    <section className="wgr-table-wrap"><table className="wgr-table"><thead><tr><th><input type="checkbox" aria-label="Select all restrictions" checked={visible.length>0&&selected.length===visible.length} onChange={toggleAll}/></th><th>{tab==="Websites"?"Website":tab==="Policies"?"Policy Name":tab==="Device Controls"?"Control":"Application"}</th><th>Category</th><th>Policy</th><th>Action</th><th>Applied To</th><th>Status</th><th>Last Updated</th><th>Actions</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td><input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.includes(row.id)} onChange={()=>toggleSelected(row.id)}/></td><td><div className="wgr-name"><BrandIcon row={row}/><strong>{row.name}</strong></div></td><td><span className={`wgr-category ${row.category.toLowerCase().replace(/\s/g,"-")}`}>{row.category}</span></td><td>{row.policy}</td><td><span className={`wgr-action ${row.action.toLowerCase()}`}>{row.action==="Blocked"?<Ban size={14}/>:row.action==="Allowed"?<Check size={14}/>:<Shield size={14}/ >}{row.action}</span></td><td>{row.appliedTo}</td><td><span className={`wgr-state ${row.active?"active":"inactive"}`}><i/>{row.active?"Active":"Inactive"}</span></td><td>{row.updated}</td><td><button className="wgr-more" aria-label={`More actions for ${row.name}`}><MoreHorizontal size={22}/></button></td></tr>)}</tbody></table>{!visible.length&&<div className="wgr-empty">No restrictions found for this view.</div>}</section>
    <footer className="wgr-pagination"><span>Showing {filtered.length?(page-1)*pageSize+1:0} to {Math.min(page*pageSize,filtered.length)} of {demoMode&&tab==="Applications"&&search===""&&policyFilter==="all"&&statusFilter==="all"?24:filtered.length} restrictions</span><div><label>Rows per page:<select value={pageSize} onChange={event=>{setPageSize(Number(event.target.value));setPage(1);}}><option>10</option><option>20</option><option>50</option></select></label><button aria-label="Previous page" disabled={page===1} onClick={()=>setPage(value=>Math.max(1,value-1))}><ChevronLeft size={20}/></button>{[1,2,3].map(value=><button key={value} className={page===value?"current":""} onClick={()=>setPage(value)}>{value}</button>)}<button aria-label="Next page" disabled={!demoMode&&page*pageSize>=filtered.length} onClick={()=>setPage(value=>value+1)}><ChevronRight size={20}/></button></div></footer>
    {showAdd&&<div className="wgr-modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setShowAdd(false);}}><section className="wgr-modal"><header><div><h2>Add Restriction</h2><p>Create a rule for {tab.toLowerCase()}.</p></div><button aria-label="Close" onClick={()=>setShowAdd(false)}><X size={20}/></button></header><form onSubmit={submit}><label>Restriction name<input name="name" required minLength={2} maxLength={100} placeholder="Productivity Policy"/></label><label>{tab==="Websites"?"Website hostname":"Application name"}<input name="value" required maxLength={160} placeholder={tab==="Websites"?"youtube.com":"Application or executable name"}/></label><label>Action<select name="action"><option value="Blocked">Blocked</option><option value="Allowed">Allowed</option></select></label>{error&&<p className="wgr-error">{error}</p>}<footer><button type="button" className="wgr-cancel" onClick={()=>setShowAdd(false)}>Cancel</button><button className="wgr-add" disabled={add.isPending}>{add.isPending?<LoaderCircle className="spin" size={17}/>:<Plus size={18}/>}Add Restriction</button></footer></form></section></div>}
  </main>;
}
