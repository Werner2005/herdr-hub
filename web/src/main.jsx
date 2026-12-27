import React, { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { StoragePanel, GroupsPanel, WorkspaceVolumes } from "./shared-storage.jsx";
import { ExpandableEntry } from "./expandable-entry.jsx";
import { ResourceFields, WorkspaceResourceSettings } from "./workspace-resources.jsx";
import { WorkspacePorts } from "./workspace-ports.jsx";
import { ConfigurationsPanel, WorkspaceConfigurations, CreateWorkspaceConfigurations } from "./configurations.jsx";
import { APITokensPanel } from "./api-tokens.jsx";
import { EgressEditor, WorkspaceEgress } from "./egress.jsx";
import { Modal } from "./modal.jsx";
import { Field, Form } from "./form.jsx";
import { WorkspaceLogs } from "./workspace-logs.jsx";
import { WorkspaceWorkloads } from "./workspace-workloads.jsx";

function App() {
 const [user,setUser]=useState(null), [items,setItems]=useState([]), [users,setUsers]=useState([]);
 const [config,setConfig]=useState({}), [busy,setBusy]=useState(false), [error,setError]=useState("");
  const [resourceDefaults,setResourceDefaults]=useState({}), [settingsMessage,setSettingsMessage]=useState("");
  const [securityLimits,setSecurityLimits]=useState({});
 const [egressDefaults,setEgressDefaults]=useState(null);
 const [newResources,setNewResources]=useState(null);
 const [username,setUsername]=useState(""), [password,setPassword]=useState("");
 const [name,setName]=useState(""), [key,setKey]=useState(""), [owner,setOwner]=useState(""), [size,setSize]=useState("10Gi");
 const [newUsername,setNewUsername]=useState(""), [newPassword,setNewPassword]=useState(""), [role,setRole]=useState("user");
 const [webToken,setWebToken]=useState(null), [sizes,setSizes]=useState({});
  const [volumes,setVolumes]=useState([]), [groups,setGroups]=useState([]);
 const [configurations,setConfigurations]=useState([]);
 const [newConfigurations,setNewConfigurations]=useState([]);
 const [sshKeys,setSSHKeys]=useState({}), [keyMessages,setKeyMessages]=useState({});
 const [view,setView]=useState("workspaces"), [userPasswords,setUserPasswords]=useState({}), [userMessages,setUserMessages]=useState({});
 const [dark,setDark]=useState(()=>localStorage.getItem("herdr-theme") ? localStorage.getItem("herdr-theme")==="dark" : window.matchMedia("(prefers-color-scheme: dark)").matches);
 const admin=user?.role==="admin";
 useEffect(()=>{document.documentElement.dataset.theme=dark?"dark":"light";localStorage.setItem("herdr-theme",dark?"dark":"light");},[dark]);
  const api=useCallback(async function(path,method="GET",body,signal) {
   const r=await fetch(`/api/${path}`,{method,signal,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  if(r.status===204)return;
   const data=await r.json().catch(()=>undefined);
   if(!r.ok){
    if(r.status===401 && path!=="login")clearSession();
     throw Object.assign(new Error(data?.error||`Request failed (${r.status})`),{field:data?.field,status:r.status});
   }
    if(data===undefined)throw new Error("The server returned an invalid response.");
    return data;
  },[]);
 async function refresh(){const [workspaces,storage,teams,configurationItems,egress]=await Promise.all([api("workspaces"),api("volumes"),api("groups"),api("configurations"),api("egress-defaults")]);setItems(workspaces);setVolumes(storage);setGroups(teams);setConfigurations(configurationItems);setEgressDefaults(egress);}
  async function connect(u){const c=await api("config");setConfig(c);setResourceDefaults(c.resource_defaults);setSecurityLimits(c.security_limits);setSettingsMessage("");setSize(c.storage_size);await refresh();if(u.role==="admin")setUsers(await api("users"));setOwner(u.username);setUser(u);}
 useEffect(()=>{api("me").then(connect).catch(()=>{});},[]);
 useEffect(()=>{if(!user)return;const timer=setInterval(()=>refresh().catch(e=>setError(e.message)),10000);return()=>clearInterval(timer);},[user]);
  async function action(fn, handleError){
   setBusy(true);setError("");
   try{await fn();if(user)await refresh();}
    catch(e){if(!handleError?.(e))setError(e.message);if(user)await refresh().catch(()=>{});}
    finally{setBusy(false);}
   }
  async function login(){const u=await api("login","POST",{username,password});setPassword("");await connect(u);}
 function clearSession(){setUser(null);setItems([]);setUsers([]);setVolumes([]);setGroups([]);setConfigurations([]);setNewConfigurations([]);setEgressDefaults(null);setWebToken(null);setSSHKeys({});setKeyMessages({});setUserPasswords({});setUserMessages({});setNewPassword("");setSizes({});setNewResources(null);setView("workspaces");}
 function navigate(next){setView(next);setError("");setWebToken(null);}
 async function logout(){setBusy(true);setError("");try{await api("logout","POST");clearSession();}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function create(){await api("workspaces","POST",{name,ssh_public_key:key,owner,storage_size:size,configurations:newConfigurations,...(newResources?{resources:newResources}:{})});setName("");setKey("");setNewResources(null);setNewConfigurations([]);setView("workspaces");}
  async function createUser(){await api("users","POST",{username:newUsername,password:newPassword,role});setNewUsername("");setNewPassword("");setUsers(await api("users"));}
  async function manageUser(username,body){await api(`users/${username}`,"PATCH",body);setUsers(await api("users"));if(body.password)setUserPasswords(passwords=>({...passwords,[username]:""}));setUserMessages(messages=>({...messages,[username]:body.password?"Password updated. Other sessions have been signed out.":"Role updated."}));}
 function savedKeys(item){return (item.ssh_public_key||"").split("\n").map(key=>key.trim()).filter(Boolean);}
  function usageSummary(item){
   if(item.status==="undeployed")return "CPU / memory: not running";
   const usage=item.usage?`CPU: ${Math.round(item.usage.cpu_millicores*10)/10}m · Memory: ${(item.usage.memory_bytes/1048576).toFixed(1)} MiB`:"CPU / memory usage: unavailable";
   return `${usage} · Restarts (current pod): ${item.restart_count ?? "unavailable"}`;
  }
  async function saveKeys(item,keys,added=false){setKeyMessages(messages=>({...messages,[item.name]:""}));await api(`workspaces/${item.name}/ssh-key`,"PATCH",{ssh_public_key:keys});if(added)setSSHKeys(drafts=>({...drafts,[item.name]:""}));setKeyMessages(messages=>({...messages,[item.name]:"SSH keys saved. The workspace is restarting to apply them."}));}
 return <div className="app-shell">
  <header className="topbar"><a className="brand" href="/">Herdr <span className="brand-hub">Hub</span></a><span className="topbar-context">{user?`${user.username} · ${user.role}`:"Kubernetes workspaces"}</span></header>
  <aside className="sidebar" aria-label="Sidebar">
   <nav aria-label="Main navigation">
    {user?<><button className="nav-button" aria-current={view==="workspaces"?"page":undefined} onClick={()=>navigate("workspaces")}>Workspaces</button>{admin&&<><button className="nav-button" aria-current={view==="create"?"page":undefined} onClick={()=>navigate("create")}>Create workspace</button><button className="nav-button" disabled={busy} aria-current={view==="users"?"page":undefined} onClick={()=>{navigate("users");action(async()=>setUsers(await api("users")));}}>Users</button></>}</>:<span className="nav-label">Sign in</span>}
    </nav>
      {admin&&<nav aria-label="Administration"><button className="nav-button" disabled={busy} aria-current={view==="api-tokens"?"page":undefined} onClick={()=>navigate("api-tokens")}>API tokens</button><button className="nav-button" disabled={busy} aria-current={view==="settings"?"page":undefined} onClick={()=>{navigate("settings");setSettingsMessage("");action(async()=>{const c=await api("config");setConfig(c);setResourceDefaults(c.resource_defaults);setSecurityLimits(c.security_limits);});}}>Workspace defaults</button></nav>}
    {user&&<nav aria-label="Sharing"><button className="nav-button" aria-current={view==="storage"?"page":undefined} onClick={()=>navigate("storage")}>Shared storage</button><button className="nav-button" aria-current={view==="groups"?"page":undefined} onClick={()=>navigate("groups")}>Groups</button></nav>}
     {user&&<nav aria-label="Configuration"><button className="nav-button" aria-current={view==="configurations"?"page":undefined} onClick={()=>navigate("configurations")}>ConfigMaps &amp; Secrets</button><button className="nav-button" aria-current={view==="egress"?"page":undefined} onClick={()=>navigate("egress")}>Network access</button></nav>}
   <div className="sidebar-actions"><button className="secondary-button" aria-pressed={dark} onClick={()=>setDark(!dark)}>{dark?"Light mode":"Dark mode"}</button>{user&&<button disabled={busy} className="secondary-button" onClick={logout}>Sign out</button>}</div>
  </aside>
  <main className="page" id="main-content">
       <section className="page-heading"><h1>{!user?"Welcome to Herdr Hub":view==="egress"?"Network access":view==="api-tokens"?"API tokens":view==="configurations"?"ConfigMaps & Secrets":view==="settings"?"Workspace defaults":view==="storage"?"Shared storage":view==="groups"?"Groups":view==="users"?"User management":view==="create"?"Create a workspace":admin?"All workspaces":"My workspaces"}</h1><p className="intro-copy">{view==="users"&&admin?"Manage accounts, roles, and passwords.":"Persistent workspaces with web UI and dedicated SSH access."}</p></section>
   {error&&<div className="error-banner" role="alert">{error}</div>}
     {!user?<Form className="hub-card login-card" action={action} busy={busy} onSubmit={login}><h2>Sign in</h2><label>Username<Field name="username" required value={username} onChange={e=>setUsername(e.target.value)} autoComplete="username"/></label><label>Password<Field name="password" type="password" required value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password"/></label><button className="primary-button" disabled={busy}>Sign in</button></Form>:<>
        {view==="storage"&&<StoragePanel user={user} users={users} volumes={volumes} groups={groups} config={config} api={api} action={action} busy={busy}/>}
        {view==="configurations"&&<ConfigurationsPanel user={user} configurations={configurations} api={api} action={action} busy={busy}/>}
        {view==="egress"&&<><section className="hub-card"><h2>Default outbound rules — all workspaces</h2><p className="intro-copy">{admin?"Admin rules apply immediately to all existing and future workspaces.":"Managed by your administrator. You cannot change these defaults."}</p><EgressEditor settings={egressDefaults} endpoint="egress-defaults" api={api} action={action} busy={busy} editable={admin}/></section><section className="hub-card"><h2>{admin?"Workspace-specific rules":"My workspace-specific rules"}</h2>{items.map(item=><ExpandableEntry key={item.name} name={item.name} summary={`${item.egress?.rules?.length||0} additional outbound rules`}><WorkspaceEgress item={item} api={api} action={action} busy={busy}/></ExpandableEntry>)}</section></>}
        {view==="groups"&&<GroupsPanel user={user} groups={groups} api={api} action={action} busy={busy}/>}
        {admin&&view==="api-tokens"&&<APITokensPanel api={api} action={action} busy={busy}/>}
       {admin&&view==="settings"&&<Form className="hub-card" action={action} busy={busy} onSubmit={async()=>{setSettingsMessage("");const c=await api("config","PATCH",{resource_defaults:resourceDefaults,security_limits:securityLimits});setConfig(c);setResourceDefaults(c.resource_defaults);setSecurityLimits(c.security_limits);setSettingsMessage("Defaults and security limits saved. Existing allocations are not automatically reduced.");}}><h2>CPU and memory</h2>
       <p className="intro-copy">Requests reserve capacity for scheduling. Limits cap usage. These defaults apply to new workspaces only; existing workspaces keep their saved values, including after undeploying and deploying again.</p>
        {[["cpu_request","CPU request","500m"],["cpu_limit","CPU limit","2"],["memory_request","Memory request","1Gi"],["memory_limit","Memory limit","4Gi"]].map(([field,label,placeholder])=><label key={field}>{label}<Field name={field} required disabled={busy} maxLength={32} value={resourceDefaults[field]??""} onChange={e=>{setResourceDefaults({...resourceDefaults,[field]:e.target.value});setSettingsMessage("");}} placeholder={placeholder}/></label>)}
        <p className="intro-copy">CPU: cores (2, 0.5) or millicores (500m). Memory: whole bytes or Ki/Mi/Gi/Ti (512Mi, 4Gi). Requests cannot exceed limits. Defaults must have a finite CPU limit within the security maximums.</p>
        <h3>Owner security maximums</h3>
        <p className="intro-copy">Enforced on non-admin resource edits and storage allocations. Total storage includes owned workspace homes and shared volumes recorded in Hub. Admins may override these budgets.</p>
         {[["cpu","Maximum CPU per workspace"],["memory","Maximum memory per workspace"],["volume_gi","Maximum shared-volume size (Gi)",1048576],["user_storage_gi","Maximum total storage per owner (Gi)",1048576],["user_volumes","Maximum shared volumes per owner",1000]].map(([field,label,max])=><label key={field}>{label}<Field name={field} required type={max?"number":"text"} min={max?1:undefined} max={max} step={max?1:undefined} disabled={busy} value={securityLimits[field]??""} onChange={e=>{const value=e.target.value;setSecurityLimits({...securityLimits,[field]:max&&value!==""?Number(value):value});setSettingsMessage("");}}/></label>)}
        <button className="primary-button" disabled={busy}>Save defaults</button>{settingsMessage&&<p className="intro-copy" role="status">{settingsMessage}</p>}
       </Form>}
      {admin&&view==="create"&&<Form className="hub-card" action={action} busy={busy} onSubmit={create}><h2>Workspace details</h2>
       <label>Workspace name<Field name="name" required pattern="[a-z]([a-z0-9\-]*[a-z0-9])?" title="Start with a lowercase letter. Use lowercase letters, digits or internal hyphens." maxLength={40} value={name} onChange={e=>setName(e.target.value)} placeholder="my-project"/></label>
      <p className="intro-copy">https://{name||"my-project"}.{config.domain}</p>
        <label>Owner<Field as="select" name="owner" required disabled={busy} value={owner} onChange={e=>{setOwner(e.target.value);setNewConfigurations([]);}}>{users.map(u=><option key={u.username} value={u.username}>{u.username} ({u.role})</option>)}</Field></label>
        <label>SSH public keys<Field as="textarea" name="ssh_public_key" required rows={4} value={key} onChange={e=>setKey(e.target.value)} placeholder="ssh-ed25519 AAAA… user@computer"/></label>
       <p className="intro-copy">Paste one or more public keys. Extra spaces, tabs, and wrapped key data are normalized automatically.</p>
       <label>Home disk size<Field name="storage_size" required pattern="[1-9][0-9]*Gi" title="Enter a positive whole Gi value, for example 20Gi." value={size} onChange={e=>setSize(e.target.value)} placeholder="20Gi"/></label>
       <p className="intro-copy">A dedicated SSH port is allocated automatically.</p>
        <h4>Workspace CPU and memory</h4>
        <ResourceFields value={newResources??config.resource_defaults} onChange={setNewResources} disabled={busy}/>
         <p className="intro-copy">Starts with the admin defaults. Edit these values to override them for this workspace only.</p>
       <CreateWorkspaceConfigurations owner={owner} configurations={configurations} value={newConfigurations} onChange={setNewConfigurations} busy={busy}/>
        <button className="primary-button" disabled={busy}>Create workspace</button>
      </Form>}
      {admin&&view==="users"&&<section className="hub-grid"><Form className="hub-card" action={action} busy={busy} onSubmit={createUser}><h2>Create an account</h2>
       <label>Username<Field name="username" required pattern="[A-Za-z]([A-Za-z0-9\-]*[A-Za-z0-9])?" title="Start with a letter. Use letters, digits or internal hyphens." maxLength={40} value={newUsername} onChange={e=>setNewUsername(e.target.value)} autoComplete="off"/></label>
       <label>Password<Field name="password" type="password" required minLength={12} maxLength={72} value={newPassword} onChange={e=>setNewPassword(e.target.value)} autoComplete="new-password"/></label>
       <label>Role<Field as="select" name="role" value={role} onChange={e=>setRole(e.target.value)}><option value="user">User</option><option value="admin">Admin</option></Field></label>
      <button className="primary-button" disabled={busy}>Create account</button>
      </Form><section className="hub-card"><div className="panel-heading"><h2>Accounts ({users.length})</h2><button className="secondary-button" disabled={busy} onClick={()=>action(async()=>setUsers(await api("users")))}>Refresh</button></div>
       {users.map(account=>{const self=account.username===user.username;const assigned=items.filter(item=>item.owner===account.username).length;return <ExpandableEntry key={account.username} name={`${account.username}${self?" (you)":""}`} badge={account.role} summary={`${assigned} assigned workspace${assigned===1?"":"s"}`}>
        <Form action={action} busy={busy} onSubmit={form=>manageUser(account.username,{role:form.elements.namedItem("role").value})}>
         <label>Role<Field as="select" name="role" disabled={busy||self} value={account.role} onChange={e=>e.currentTarget.form.requestSubmit()}><option value="user">User</option><option value="admin">Admin</option></Field></label>
        </Form>
        <Form action={action} busy={busy} onSubmit={()=>manageUser(account.username,{password:userPasswords[account.username]})}><label>New password<Field name="password" type="password" required minLength={12} maxLength={72} autoComplete="new-password" disabled={busy} value={userPasswords[account.username]??""} onChange={e=>{setUserPasswords({...userPasswords,[account.username]:e.target.value});setUserMessages({...userMessages,[account.username]:""});}}/></label><div className="hub-actions"><button className="secondary-button" disabled={busy}>Reset password</button><button type="button" className="secondary-button" disabled={busy||self||assigned>0} onClick={()=>{if(confirm(`Delete user ${account.username}?`))action(async()=>{await api(`users/${account.username}`,"DELETE");setUsers(await api("users"));if(owner===account.username)setOwner(user.username);});}}>Delete user</button></div></Form>
       {assigned>0&&<p className="intro-copy">Reassign workspaces before deleting this account.</p>}
       {userMessages[account.username]&&<p role="status" className="intro-copy">{userMessages[account.username]}</p>}
       </ExpandableEntry>;})}
     </section></section>}
     {view==="workspaces"&&<section className="hub-card"><div className="panel-heading"><h2>Workspaces ({items.length})</h2><button className="secondary-button" disabled={busy} onClick={()=>action(async()=>{})}>Refresh</button></div>
      {items.length===0&&<p>{admin?"Create a workspace to get started.":"No workspaces assigned. Ask your administrator to create one."}</p>}
        {items.map(item=><ExpandableEntry key={item.name} name={item.name} badge={item.status} summary={`${usageSummary(item)} · Home disk: ${item.storage_size}${admin?` · Owner: ${item.owner||"unassigned"}`:""} · ${(item.volumes||[]).length} shared volume${(item.volumes||[]).length===1?"":"s"}${item.error?" · Error — expand for details":""}`}>
          <p className="intro-copy">Current usage — {usageSummary(item)}{item.usage?` · Sampled ${new Date(item.usage.sampled_at).toLocaleTimeString()}`:""}. Refreshed every 10 seconds. CPU is sampled usage; 1000m equals one core. Memory is the container working set. The restart count starts over when the pod is replaced.</p>
          {config.workspace_logs_enabled && !["undeployed","undeploying","deleting"].includes(item.status) && <WorkspaceLogs key={item.owner} name={item.name} api={api}/>}
         <WorkspaceVolumes item={item} volumes={volumes} api={api} action={action} busy={busy||["undeployed","undeploying"].includes(item.status)}/>
          <WorkspaceConfigurations item={item} configurations={configurations} api={api} action={action} busy={busy||["deleting","undeploying"].includes(item.status)}/>
           <WorkspacePorts item={item} api={api} action={action} busy={busy}/>
           <WorkspaceEgress item={item} api={api} action={action} busy={busy}/>
         {admin&&<Form action={action} busy={busy} onSubmit={async form=>{
          const owner=form.elements.namedItem("owner").value;
          if(!confirm("Transfer ownership? The workspace will stop, its web token will rotate, and all SSH keys will be removed. Retained home files are not sanitized and must be trusted."))return;
          await api(`workspaces/${item.name}/owner`,"PATCH",{owner});
         }}><label>Assign owner<Field as="select" name="owner" required value={item.owner} disabled={busy} onChange={e=>e.currentTarget.form.requestSubmit()}><option value="" disabled>Unassigned</option>{users.map(u=><option key={u.username} value={u.username}>{u.username}</option>)}</Field></label></Form>}
        {!["undeployed","undeploying"].includes(item.status)&&<><a href={item.url} target="_blank" rel="noreferrer">Open Herdr web UI ↗</a>
         {item.ssh_port>0&&<p><code>ssh -p {item.ssh_port} dev@{item.ssh_host||"gateway-address"}</code></p>}</>}
        {item.status==="undeployed"&&<p className="intro-copy">Undeployed to save runtime resources. Your home files, credentials, and shared-volume assignments are retained. Deploy to reconnect.</p>}
         {item.resources&&<p className="intro-copy">CPU request: {item.resources.cpu_request} · limit: {item.resources.cpu_limit||"none"}. Memory request: {item.resources.memory_request} · limit: {item.resources.memory_limit}.</p>}
           <WorkspaceResourceSettings item={item} defaults={config.resource_defaults} api={api} action={action} busy={busy} limits={admin?undefined:config.security_limits}/>
           <WorkspaceWorkloads key={item.owner} item={item} admin={admin} api={api} action={action} busy={busy}/>
         <h4>SSH public keys ({savedKeys(item).length})</h4>
          <ul className="ssh-key-list">{savedKeys(item).map((saved,index)=><li key={`${index}-${saved}`}><code>{saved}</code><button type="button" className="secondary-button" aria-label={`Remove SSH key ${index+1} from ${item.name}`} disabled={busy||item.status==="deleting"} onClick={()=>action(()=>saveKeys(item,savedKeys(item).filter((_,i)=>i!==index).join("\n")))}>Remove</button></li>)}</ul>
         {savedKeys(item).length===0&&<p className="intro-copy">No SSH keys. Add a key to enable SSH access.</p>}
          <Form action={action} busy={busy} onSubmit={()=>{
           const draft=sshKeys[item.name]??"";
           if(!draft.trim())throw Object.assign(new Error("Paste at least one OpenSSH public key."),{field:"ssh_public_key"});
           return saveKeys(item,[...savedKeys(item),draft].join("\n"),true);
          }}>
           <label>Add SSH public keys<Field as="textarea" name="ssh_public_key" required rows={3} disabled={busy||item.status==="deleting"} value={sshKeys[item.name]??""} onChange={e=>{setSSHKeys({...sshKeys,[item.name]:e.target.value});setKeyMessages({...keyMessages,[item.name]:""});}} placeholder="ssh-ed25519 AAAA… user@computer"/></label>
          <p className="intro-copy">Paste one or more keys; extra whitespace is normalized. Adding or removing keys restarts the workspace and disconnects active sessions. Your home files are retained. Removing every key disables SSH access.</p>
           <button className="secondary-button" disabled={busy||item.status==="deleting"}>Add SSH keys</button>
         {keyMessages[item.name]&&<p role="status" className="intro-copy">{keyMessages[item.name]}</p>}
         </Form>
       {item.error&&<p role="alert" className="error-banner">{item.error}</p>}
        {admin&&<Form action={action} busy={busy} onSubmit={()=>api(`workspaces/${item.name}/size`,"PATCH",{storage_size:sizes[item.name]||item.storage_size})}><label>Expand home disk<Field name="storage_size" required pattern="[1-9][0-9]*Gi" title="Enter a positive whole Gi value, for example 20Gi." value={sizes[item.name]??item.storage_size} onChange={e=>setSizes({...sizes,[item.name]:e.target.value})}/></label><button className="secondary-button" disabled={busy||item.status==="deleting"}>Expand disk</button></Form>}
        <div className="hub-actions">
         <button className="secondary-button" disabled={busy||!["undeployed","unavailable","error","pending"].includes(item.status)} onClick={()=>action(()=>api(`workspaces/${item.name}/deploy`,"POST"))}>Deploy</button>
         <button className="secondary-button" disabled={busy||item.status==="deleting"||item.status==="undeployed"} onClick={()=>{if(confirm(`Undeploy ${item.name}? Active sessions will disconnect. Your files and settings will be retained.`))action(async()=>{await api(`workspaces/${item.name}/undeploy`,"POST");setWebToken(null);});}}>{item.status==="undeploying"?"Retry undeploy":"Undeploy"}</button>
           <button className="secondary-button" aria-haspopup="dialog" disabled={busy} onClick={()=>action(async()=>{const data=await api(`workspaces/${item.name}/token`);setWebToken({name:item.name,value:atob(data.token_base64)});})}>Web login token</button>
          {admin&&<button className="secondary-button" disabled={busy||item.status==="deleting"} onClick={()=>{if(confirm(`Rotate the web token for ${item.name}? This stops the workspace and disconnects all sessions. Deploy it again after rotation.`))action(async()=>{setWebToken(null);await api(`workspaces/${item.name}/token`,"POST");});}}>Rotate web token</button>}
         {admin&&<button className="secondary-button" disabled={busy||["deleting","undeployed","undeploying"].includes(item.status)} onClick={()=>action(()=>api(`workspaces/${item.name}/retry`,"POST"))}>Retry provisioning</button>}
        <button className="secondary-button" disabled={busy} onClick={()=>{if(confirm(`Delete runtime ${item.name}? Its home volume will be retained.`))action(async()=>{await api(`workspaces/${item.name}`,"DELETE");setWebToken(null);});}}>Delete runtime</button>
       </div>
       </ExpandableEntry>)}
     </section>}
     {view==="workspaces"&&webToken&&<Modal title={`${webToken.name}: web login token`} onClose={()=>setWebToken(null)}>
      <p>Enter this token in the Herdr web UI sign-in screen.</p>
      <label>Web login token<input readOnly value={webToken.value} autoComplete="off" data-autofocus/></label>
     </Modal>}
   </>}
  </main>
 </div>;
}
createRoot(document.getElementById("root")).render(<App/>);
