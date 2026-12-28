import React, { useState } from "react";
import { Field, Form } from "./form.jsx";
import { portDraftError } from "./workspace-ports.js";

export function WorkspacePorts({ item, api, action, busy }) {
 const [name,setName]=useState(""), [protocol,setProtocol]=useState("HTTP"), [port,setPort]=useState("3000");
 const [workspaceAccess,setWorkspaceAccess]=useState(false);
 const disabled=busy||["deleting","undeploying"].includes(item.status);
 async function save(){
  const error=portDraftError(name,protocol,port,item.ports||[]);
  if(error)throw Object.assign(new Error(error.message),{field:error.field});
  await api(`workspaces/${item.name}/ports`,"POST",{name,protocol,internal_port:Number(port),workspace_access:workspaceAccess});
  setName("");
  setWorkspaceAccess(false);
 }
 return <section aria-label={`Exposed ports for ${item.name}`}>
  <h4>Exposed ports</h4>
   <p className="intro-copy">Exports are accessible to anyone who can reach the gateway, without Hub authentication. Protect sensitive apps yourself. Only expose trusted HTTP apps: browser cookies can be shared across ports of the workspace hostname. Apps must listen on 0.0.0.0, not localhost. HTTP exports use HTTPS at the gateway.</p>
  <ul className="ssh-key-list">{(item.ports||[]).map(mapping=><li key={mapping.name}>
   <div><strong>{mapping.name}</strong> · {mapping.protocol} → {mapping.internal_port}<br/>
     {!mapping.address?<span>Awaiting external port allocation</span>:mapping.protocol==="HTTP"?<a href={mapping.address} target="_blank" rel="noreferrer">{mapping.address}</a>:<code>{mapping.address}</code>}
    <label><input type="checkbox" checked={Boolean(mapping.workspace_access)} disabled={disabled||mapping.deleting}
     onChange={event=>{
      const workspace_access=event.target.checked;
      action(()=>api(`workspaces/${item.name}/ports/${mapping.name}`,"PATCH",{workspace_access}));
     }}/> Allow {item.name} to connect to this export</label>
    <p role="status">{mapping.deleting?"Deleting":mapping.status}{mapping.error?` — ${mapping.error}`:""}</p>
   </div>
   <button type="button" className="secondary-button" disabled={disabled} onClick={()=>{if(confirm(`Remove ${mapping.name}? External connections to this export will stop.`))action(()=>api(`workspaces/${item.name}/ports/${mapping.name}`,"DELETE"));}}>Remove</button>
  </li>)}</ul>
   <Form action={action} busy={busy} onSubmit={save}>
    <label>Export name<Field name="name" required maxLength={40} pattern="[a-z]([a-z0-9\-]*[a-z0-9])?" title="Start with a lowercase letter. Use lowercase letters, digits or internal hyphens." value={name} disabled={disabled} onChange={e=>setName(e.target.value)} placeholder="my-app"/></label>
    <label>Protocol<Field as="select" name="protocol" disabled={disabled} value={protocol} onChange={e=>setProtocol(e.target.value)}>{["HTTP","TCP","UDP"].map(value=><option key={value}>{value}</option>)}</Field></label>
     <label>Internal port<Field name="internal_port" required type="number" min="1" max="65535" step="1" disabled={disabled} value={port} onChange={e=>setPort(e.target.value)}/></label>
     <label><Field name="workspace_access" type="checkbox" disabled={disabled} checked={workspaceAccess} onChange={e=>setWorkspaceAccess(e.target.checked)} caption="Allow this workspace to connect to its exported address"/></label>
   <p className="intro-copy">All exports use {item.name}'s workspace hostname with an automatically assigned external port. HTTP exports use HTTPS on that port; the workspace web UI stays on port 443. Mappings are retained while undeployed. Ready means the gateway accepted the route, not that your app is running.</p>
    <button className="secondary-button" disabled={disabled}>Expose port</button>
   </Form>
 </section>;
}
