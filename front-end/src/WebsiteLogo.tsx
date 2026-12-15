import { useState } from "react";

type Props = { domain: string };

function hostnameFor(value: string) {
  const input = value.trim();
  if (!input || input === "—" || input === "-") return "";
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(input) ? input : `https://${input}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.hostname : "";
  } catch {
    return "";
  }
}

export function WebsiteLogo({ domain }: Props) {
  const host = hostnameFor(domain);
  return host ? <WebsiteFavicon key={host} host={host} domain={domain} /> : <Fallback domain={domain} host="" />;
}

function WebsiteFavicon({ host, domain }: { host: string; domain: string }) {
  const [failed, setFailed] = useState(false);
  if (host && !failed) {
    return <span className="ea-site-logo ea-site-favicon" title={host}>
      <img src={`https://${host}/favicon.ico`} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    </span>;
  }
  return <Fallback domain={domain} host={host}/>;
}

function Fallback({ domain, host }: { domain: string; host: string }) {
  const name = host.replace(/^www\./, "").split(".")[0] || domain.trim();
  const initial = name.slice(0, 1).toLocaleUpperCase() || "?";
  return <span className="ea-site-logo ea-site-fallback" role="img" aria-label={`${domain} website`} title={domain}>{initial}</span>;
}
