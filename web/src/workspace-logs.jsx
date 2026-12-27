import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Modal } from "./modal.jsx";

export function WorkspaceLogs({ name, api }) {
 const [open, setOpen] = useState(false);
 return <>
  <button type="button" className="secondary-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>View pod logs</button>
  {open && <LogDialog name={name} api={api} onClose={() => setOpen(false)}/>}
 </>;
}

function LogDialog({ name, api, onClose }) {
 const [previous, setPrevious] = useState(false);
 const [autoScroll, setAutoScroll] = useState(true);
 const [snapshot, setSnapshot] = useState(null);
 const [error, setError] = useState("");
 const [refresh, setRefresh] = useState(0);
 const output = useRef(null);

 useEffect(() => {
  const controller = new AbortController();
  let timer;
  async function load() {
   try {
    const data = await api(`workspaces/${name}/logs${previous ? "?previous=true" : ""}`, "GET", undefined, controller.signal);
    if (controller.signal.aborted) return;
    setSnapshot(data);
    setError("");
   } catch (e) {
    if (controller.signal.aborted) return;
    setSnapshot(null);
    setError(e.message);
   }
   if (!previous) timer = window.setTimeout(load, 5000);
  }
  load();
  return () => {
   controller.abort();
   window.clearTimeout(timer);
  };
 }, [api, name, previous, refresh]);

 useLayoutEffect(() => {
  const pane = output.current;
  if (autoScroll && pane) pane.scrollTop = pane.scrollHeight;
 }, [snapshot, autoScroll]);

 return <Modal title={`${name}: pod logs`} onClose={onClose}>
  <div className="hub-actions">
   <label>Log source <select value={previous ? "previous" : "current"} onChange={e => {
    setSnapshot(null);
    setError("");
    setPrevious(e.target.value === "previous");
   }}>
    <option value="current">Current container</option>
    <option value="previous">Last crash log (previous container)</option>
   </select></label>
   <label><input type="checkbox" checked={autoScroll} onChange={e => setAutoScroll(e.target.checked)}/> Auto-scroll</label>
   <button type="button" className="secondary-button" onClick={() => setRefresh(count => count + 1)}>Refresh logs</button>
  </div>
  <p className="intro-copy">Up to 2,000 lines and 256 KiB. {previous ? "Kubernetes only keeps previous logs while the same pod exists." : "Current logs refresh every five seconds."}</p>
  {error && <p className="error-banner" role="alert">{error}</p>}
  {snapshot ? <>
   <p className="intro-copy">Pod: <code>{snapshot.pod}</code></p>
   <pre ref={output} className="pod-log-output" tabIndex={0} aria-label="Container log output">{snapshot.logs || "The container has not written any logs."}</pre>
  </> : !error && <p role="status">Loading logs…</p>}
 </Modal>;
}
