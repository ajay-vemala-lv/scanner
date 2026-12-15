import type { ReactNode } from "react";
import { useState } from "react";

type Props = { name: string };

type Brand = { label: string; color: string; title: string };

const BRANDS: Array<[RegExp, Brand]> = [
  [/\b(edge|msedge)\b/, { label: "e", color: "#0878d1", title: "Microsoft Edge" }],
  [/\b(firefox)\b/, { label: "F", color: "#e66a19", title: "Firefox" }],
  [/\b(brave)\b/, { label: "B", color: "#fb542b", title: "Brave" }],
  [/\b(opera|launcher)\b/, { label: "O", color: "#ff1b2d", title: "Opera" }],
  [/\b(word|winword)\b/, { label: "W", color: "#185abd", title: "Microsoft Word" }],
  [/\b(onenote)\b/, { label: "N", color: "#7719aa", title: "Microsoft OneNote" }],
  [/\b(access)\b/, { label: "A", color: "#a4373a", title: "Microsoft Access" }],
  [/\b(on?edrive)\b/, { label: "☁", color: "#0364b8", title: "Microsoft OneDrive" }],
  [/\b(sharepoint)\b/, { label: "S", color: "#038387", title: "Microsoft SharePoint" }],
  [/\b(publisher)\b/, { label: "P", color: "#077568", title: "Microsoft Publisher" }],
  [/\b(slack)\b/, { label: "#", color: "#4a154b", title: "Slack" }],
  [/\b(zoom)\b/, { label: "Z", color: "#2d8cff", title: "Zoom" }],
  [/\b(skype)\b/, { label: "S", color: "#00aff0", title: "Skype" }],
  [/\b(whatsapp)\b/, { label: "W", color: "#25d366", title: "WhatsApp" }],
  [/\b(discord)\b/, { label: "D", color: "#5865f2", title: "Discord" }],
  [/\b(spotify)\b/, { label: "≋", color: "#1db954", title: "Spotify" }],
  [/\b(figma)\b/, { label: "F", color: "#f24e1e", title: "Figma" }],
  [/\b(jira)\b/, { label: "J", color: "#2684ff", title: "Jira" }],
  [/\b(confluence)\b/, { label: "C", color: "#1868db", title: "Confluence" }],
  [/\b(gitkraken)\b/, { label: "G", color: "#179287", title: "GitKraken" }],
  [/\b(github desktop|githubdesktop)\b/, { label: "●", color: "#24292f", title: "GitHub Desktop" }],
  [/\b(teams|ms-teams)\b/, { label: "T", color: "#6264a7", title: "Microsoft Teams" }],
  [/\b(gmail)\b/, { label: "M", color: "#ea4335", title: "Gmail" }],
  [/\b(googledrive|google drive)\b/, { label: "▲", color: "#0f9d58", title: "Google Drive" }],
  [/\b(youtube)\b/, { label: "▶", color: "#ff0033", title: "YouTube" }],
  [/\b(acrobat|acrobat reader|acrord32)\b/, { label: "A", color: "#ed1c24", title: "Adobe Acrobat" }],
  [/\b(photoshop|photoshop.exe)\b/, { label: "Ps", color: "#001e36", title: "Adobe Photoshop" }],
  [/\b(illustrator)\b/, { label: "Ai", color: "#330000", title: "Adobe Illustrator" }],
  [/\b(postman)\b/, { label: "↗", color: "#ff6c37", title: "Postman" }],
  [/\b(docker)\b/, { label: "D", color: "#2496ed", title: "Docker" }],
  [/\b(notepad\+\+|notepadpp)\b/, { label: "N++", color: "#16833a", title: "Notepad++" }],
  [/\b(notepad)\b/, { label: "N", color: "#77b7e5", title: "Notepad" }],
  [/\b(explorer|explorer.exe|file explorer)\b/, { label: "F", color: "#e8a317", title: "File Explorer" }],
  [/\b(python|pythonw)\b/, { label: "Py", color: "#3776ab", title: "Python" }],
  [/\b(node|nodejs)\b/, { label: "JS", color: "#43853d", title: "Node.js" }],
  [/\b(git bash)\b/, { label: "⌘", color: "#f05032", title: "Git Bash" }],
  [/\b(terminal|windowsterminal|powershell|pwsh)\b/, { label: ">_", color: "#263238", title: "Terminal" }],
];

function normalizedName(name: string) {
  return name.trim().replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLocaleLowerCase();
}

function BrandTile({ brand }: { brand: Brand }) {
  const [failed, setFailed] = useState(false);
  const iconSlug = brand.title.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!failed) return <span className="live-app-logo live-app-brand-icon" role="img" aria-label={brand.title} title={brand.title}><img src={`https://cdn.simpleicons.org/${iconSlug}/${brand.color.slice(1)}`} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}/></span>;
  return <span className="live-app-logo live-app-brand" role="img" aria-label={brand.title} title={brand.title} style={{ backgroundColor: brand.color }}>{brand.label}</span>;
}

function VisualStudioCodeLogo() {
  const [failed, setFailed] = useState(false);
  if (!failed) return <span className="live-app-logo vscode-logo" role="img" aria-label="Visual Studio Code" title="Visual Studio Code"><img src="https://cdn.simpleicons.org/visualstudiocode/007ACC" alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}/></span>;
  return <span className="live-app-logo vscode-logo" role="img" aria-label="Visual Studio Code" title="Visual Studio Code"><svg viewBox="0 0 32 32"><path fill="#007acc" d="M24.8 2.3 13.3 7.5 6.6 13.2 2.7 10.4.8 11.2v9.6l1.9.8 3.9-2.8 6.7 5.7 11.5 5.2c1 .5 2.2-.3 2.2-1.4V3.7c0-1.1-1.2-1.9-2.2-1.4ZM6.6 13.2l6.7 2.8-6.7 2.8-2.8-2.8 2.8-2.8Zm8.4-3.8 8.8-4.2v21.6L15 22.6l6-6.6-6-6.6Z"/></svg></span>;
}

export function LiveApplicationIcon({ name }: Props) {
  const app = normalizedName(name);
  let logo: ReactNode;

  if (/visual[\s_-]*studio[\s_-]*code|vscode|^vs[\s_-]*code$|^code(?:$|[ _-])/.test(app)) return <VisualStudioCodeLogo/>;
  else if (/chrome|google chrome/.test(app)) logo = <svg viewBox="0 0 32 32" role="img" aria-label="Google Chrome"><circle cx="16" cy="16" r="15" fill="#fbbc04"/><path fill="#ea4335" d="M2.7 8.5A15 15 0 0 1 29 8H16a8 8 0 0 0-6.9 4Z"/><path fill="#34a853" d="M29 8a15 15 0 0 1-13 23l6.5-11.3A8 8 0 0 0 16 8Z"/><circle cx="16" cy="16" r="7.6" fill="#fff"/><circle cx="16" cy="16" r="6.1" fill="#4285f4"/></svg>;
  else if (/teams|ms-teams/.test(app)) logo = <svg viewBox="0 0 32 32" role="img" aria-label="Microsoft Teams"><circle cx="24.5" cy="8" r="3.1" fill="#7b83eb"/><path fill="#5059c9" d="M20.5 12h8.1c.8 0 1.4.6 1.4 1.4v8.3c0 2-1.6 3.6-3.6 3.6h-2.2V15h-3.7v10.3H20V13.4c0-.8.6-1.4 1.4-1.4Z"/><path fill="#7b83eb" d="M3 8.2h15.7c.9 0 1.6.7 1.6 1.6v15c0 1.2-1 2.2-2.2 2.2H5.2C4 27 3 26 3 24.8V8.2Z"/><path fill="#fff" d="M6 12h9.8v2.5h-3.5v9.2H9.5v-9.2H6V12Z"/><circle cx="20.5" cy="5.8" r="3.2" fill="#5059c9"/></svg>;
  else if (/excel/.test(app)) logo = <svg viewBox="0 0 32 32" role="img" aria-label="Microsoft Excel"><path fill="#21a366" d="M16 3h12v26H16z"/><path fill="#107c41" d="M16 7h12v5H16zM16 20h12v5H16z"/><path fill="#185c37" d="M3 6.2 18 3v26L3 25.8a2 2 0 0 1-1.6-2V8.2a2 2 0 0 1 1.6-2Z"/><path fill="#fff" d="m6 11 2.8-.2 2.1 3.8 2.2-4.3 2.8-.3-3.5 6.1 3.5 6.2-2.9-.2-2.2-4-2.2 3.7-2.8-.2 3.5-5.5L6 11Z"/></svg>;
  else if (/intellij|idea64|idea$/.test(app)) logo = <svg viewBox="0 0 32 32" role="img" aria-label="IntelliJ IDEA"><path fill="#111827" d="M7 2h20l3 5v18l-5 5H5l-3-5V7z"/><path fill="#fe315d" d="m2 7 6-5h7L8 9z"/><path fill="#087cfa" d="m24 30 6-6v-7l-9 9z"/><path fill="#fff" d="M10 11h12v10H10z"/><path fill="#111827" d="M12 13h2v6h-2zm4 0h1.5v6H16zm3 0h2v1.5h-2zm0 2.2h1.7v1.5H19zm0 2.3h2v1.5h-2z"/><path fill="#ffb629" d="M8 23h16v2H8z"/></svg>;
  else if (/powerpoint|powerpnt/.test(app)) logo = <svg viewBox="0 0 32 32" role="img" aria-label="Microsoft PowerPoint"><circle cx="18" cy="16" r="13" fill="#ed6c47"/><path fill="#d35230" d="M18 3a13 13 0 0 1 0 26V3Z"/><path fill="#fff" d="M2 6h16v20H2z"/><path fill="#c43e1c" d="M4 8h10a6 6 0 0 1 0 12H8v4H4V8Zm4 3v6h5a3 3 0 0 0 0-6H8Z"/></svg>;
  else if (/outlook/.test(app)) logo = <svg viewBox="0 0 32 32" role="img" aria-label="Microsoft Outlook"><path fill="#1490df" d="M13 5h16v22H13z"/><path fill="#0078d4" d="M13 10h16v4H13zm0 9h16v4H13z"/><path fill="#005ca9" d="m2 8 13-3v22L2 24.5z"/><path fill="#fff" d="M8.5 11.2c-3 0-4.8 2.1-4.8 5.3s1.8 5.3 4.8 5.3 4.8-2.1 4.8-5.3-1.8-5.3-4.8-5.3Zm0 2.2c1.5 0 2.3 1.2 2.3 3.1s-.8 3.1-2.3 3.1-2.3-1.2-2.3-3.1.8-3.1 2.3-3.1Z"/></svg>;
  else if (/remote desktop|^mstsc$/.test(app)) logo = <svg viewBox="0 0 32 32" role="img" aria-label="Remote Desktop"><rect x="2" y="3" width="28" height="22" rx="2" fill="#168de2"/><path fill="#fff" d="M6 8h8v3H9v5H6zm20 0v8h-3v-5h-5V8zM6 20v-3h3v-5h3v8zm20 0h-8v-3h5v-5h3z"/><path fill="#365a78" d="M12 26h8v2h-8zM15 24h2v3h-2z"/></svg>;
  else {
    const brand = BRANDS.find(([pattern]) => pattern.test(app))?.[1];
    if (brand) return <BrandTile brand={brand}/>;
    const initial = name.trim().replace(/\.exe$/i, "").slice(0, 1).toLocaleUpperCase() || "?";
    return <span className="live-app-logo live-app-brand live-app-generic" role="img" aria-label={`${name} application`} title={name}>{initial}</span>;
  }

  return <span className="live-app-logo" title={name}>{logo}</span>;
}
