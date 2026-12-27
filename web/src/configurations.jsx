import React, { useEffect, useState } from "react";
import { ExpandableEntry } from "./expandable-entry.jsx";
import { privateConfigurations, initialConfigurationMapping } from "./configuration-selection.js";
import { Field, Form } from "./form.jsx";
import { Modal } from "./modal.jsx";

const emptyMapping = configuration => ({ configuration, files: [], env: [] });

function MappingFields({ configuration, kind, value, onChange, keys, disabled }) {
 const edit = (field, index, next) => onChange({ ...value, [field]: value[field].map((row, i) => i === index ? next : row) });
 return <>
  {["files", "env"].map(field => <section key={field}>
   <h4>{field === "files" ? "Files" : "Environment variables"}</h4>
    {(value[field] || []).map((row, index) => {
     const target = field === "files" ? "path" : "name";
     const prefix = `configurations.${configuration}.${field}.${index}`;
     return <div key={index}>
      <label>Configuration key<Field as="select" name={`${prefix}.key`} required disabled={disabled} value={row.key} onChange={e => edit(field, index, { ...row, key: e.target.value })}><option value="">Select a key</option>{row.key && !keys.includes(row.key) && <option value={row.key}>{row.key} (no longer available)</option>}{keys.map(key => <option key={key}>{key}</option>)}</Field></label>
      <label>{field === "files" ? "Absolute file path" : "Environment variable name"}<Field name={`${prefix}.${target}`} required disabled={disabled} value={row[target]} onChange={e => edit(field, index, { ...row, [target]: e.target.value })} placeholder={field === "files" ? "/home/dev/.config/my-tool/config.json" : "MY_API_TOKEN"}/></label>
      {field === "files" && <>
       {[["uid", "File owner UID", 0], ["gid", "File group GID", 1001]].map(([id, label, fallback]) => <label key={id}>{label} (optional)
        <Field name={`${prefix}.${id}`} type="number" min={0} max={2147483647} step={1} placeholder={String(fallback)} disabled={disabled} value={row[id] ?? ""} onChange={e => edit(field, index, { ...row, [id]: e.target.value === "" ? undefined : e.target.valueAsNumber })}/>
       </label>)}
       <label>File mode (optional, octal)<Field name={`${prefix}.mode`} inputMode="numeric" pattern="0[0-7]{3}" title="Enter four octal digits from 0000 to 0777, for example 0644." maxLength={4} placeholder={kind === "secret" ? "0440" : "0444"} disabled={disabled} value={row.mode ?? ""} onChange={e => edit(field, index, { ...row, mode: e.target.value || undefined })}/></label>
      </>}
      <button type="button" className="secondary-button" disabled={disabled} onClick={() => onChange({ ...value, [field]: value[field].filter((_, i) => i !== index) })}>Remove mapping</button>
     </div>;
    })}
   <button type="button" className="secondary-button" disabled={disabled} onClick={() => onChange({ ...value, [field]: [...(value[field] || []), { key: keys[0] || "", [field === "files" ? "path" : "name"]: "" }] })}>Add {field === "files" ? "file" : "environment variable"}</button>
  </section>)}
  <p className="intro-copy">Read-only files may be mapped under /home/dev, /mnt/config or /mnt/secrets. Leave permissions blank to use the defaults. The workspace runs as UID and GID 1001; give it read permission if it needs the file. SSH, Herdr runtime files and system paths are protected. Hub and startup environment variables are reserved. Changes restart affected workspaces and disconnect sessions.</p>
 </>;
}

function DataFields({ rows, onChange, secret, disabled }) {
 const [visible, setVisible] = useState(false);
 return <section>
  <h4>{secret ? "Secret values" : "Configuration contents"}</h4>
  {secret && <label><input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)}/> Show entered secret values</label>}
  {rows.map((row, index) => <div key={index}>
    <label>Key / file name<Field name={rows.findIndex(r => r.key === row.key) === index ? `data.${row.key}` : `duplicate_key.${index}`} required disabled={disabled} maxLength={253} pattern="[A-Za-z0-9._\-]+" title="Use letters, digits, dots, underscores or hyphens." value={row.key} onChange={e => onChange(rows.map((r, i) => i === index ? { ...r, key: e.target.value } : r))}/></label>
    <label>Value<Field as={secret && !visible ? "input" : "textarea"} name={`values.${index}`} {...(secret && !visible ? {type: "password", autoComplete: "new-password"} : {rows: 4})} disabled={disabled} value={row.value} onChange={e => onChange(rows.map((r, i) => i === index ? { ...r, value: e.target.value } : r))}/></label>
   <button type="button" className="secondary-button" disabled={disabled || rows.length === 1} onClick={() => onChange(rows.filter((_, i) => i !== index))}>Remove key</button>
  </div>)}
  <button type="button" className="secondary-button" disabled={disabled || rows.length >= 64} onClick={() => onChange([...rows, { key: "", value: "" }])}>Add key</button>
  {secret && <p className="intro-copy">Values are stored only in Kubernetes Secrets, never returned by Hub, and cleared from this form after saving. Kubernetes Secrets are not inherently encrypted at rest. Global secrets are accessible inside every workspace.</p>}
 </section>;
}

function configurationData(rows) {
 const keys = new Set();
 const encoder = new TextEncoder();
 let bytes = 0;
 for (const [index, row] of rows.entries()) {
  if (keys.has(row.key)) throw Object.assign(new Error("This key is already used above. Choose a unique key."), { field: `duplicate_key.${index}` });
  keys.add(row.key);
  bytes += encoder.encode(row.key).length + encoder.encode(row.value).length;
  if (bytes > 48000) throw Object.assign(new Error("These keys and values exceed 48,000 bytes in total. Shorten this value or reduce the other entries."), { field: `values.${index}` });
 }
 return Object.fromEntries(rows.map(row => [row.key, row.value]));
}

function ConfigMapValuesDialog({ item, api, action, busy, onClose }) {
 const [version, setVersion] = useState("");
 const [rows, setRows] = useState([]);
 const [error, setError] = useState(null);
 const endpoint = `configurations/${item.name}`;
 useEffect(() => {
  const controller = new AbortController();
  api(endpoint, "GET", undefined, controller.signal).then(result => {
   if (controller.signal.aborted) return;
   const entries = Object.entries(result.data);
   setRows(entries.length ? entries.map(([key, value]) => ({ key, value })) : [{ key: "", value: "" }]);
   setVersion(result.resource_version);
  }).catch(e => {
   if (!controller.signal.aborted) setError(e);
  });
  return () => controller.abort();
 }, [api, endpoint]);

 return <Modal title={`${item.name}: edit stored values`} busy={busy} onClose={onClose}>
  {version ? <Form action={action} busy={busy} onSubmit={async () => {
   await api(endpoint, "PUT", { data: configurationData(rows), resource_version: version });
   onClose();
  }}>
   {version === "0" && <p role="status">Enter all values to recreate the missing ConfigMap. Its old values are unavailable.</p>}
   <DataFields rows={rows} onChange={setRows} disabled={busy}/>
   <p className="intro-copy">Saving changes restarts workspaces that use this ConfigMap.</p>
   <button className="primary-button" disabled={busy}>Save values</button>
  </Form> : error ? <>
   <p className="error-banner" role="alert">{error.message}</p>
   {error.status === 404 && <button type="button" className="secondary-button" disabled={busy} onClick={() => {
    setRows(item.keys.length ? item.keys.map(key => ({ key, value: "" })) : [{ key: "", value: "" }]);
    setVersion("0");
   }}>Recreate ConfigMap</button>}
  </> : <p role="status">Loading stored values…</p>}
 </Modal>;
}

function ConfigurationEditor({ item, user, api, action, busy }) {
 const [name, setName] = useState(item?.name || ""), [kind, setKind] = useState(item?.kind || "configmap");
 const [global, setGlobal] = useState(item?.global || false), [mapping, setMapping] = useState(item?.mapping || emptyMapping(""));
  const [replace, setReplace] = useState(!item), [rows, setRows] = useState(item ? item.keys.map(key => ({ key, value: "" })) : [{ key: "config.json", value: "" }]);
  const [valuesOpen, setValuesOpen] = useState(false);
  async function submit() {
   const data = replace ? configurationData(rows) : undefined;
  await api(item ? `configurations/${item.name}` : "configurations", item ? "PUT" : "POST", { name, kind, global, mapping: { ...mapping, configuration: name }, ...(replace ? { data } : {}) });
  const savedKeys = item ? (replace ? Object.keys(data) : item.keys) : ["config.json"];
  setRows(savedKeys.map(key => ({ key, value: "" })));
  if (!item) { setName(""); setMapping(emptyMapping("")); setGlobal(false); } else setReplace(false);
 }
 const keys = replace ? [...new Set(rows.map(row => row.key).filter(Boolean))] : item.keys;
  return <><Form action={action} busy={busy} onSubmit={submit}>
   {!item && <><label>Name<Field name="name" required pattern="[a-z]([a-z0-9\-]*[a-z0-9])?" title="Start with a lowercase letter. Use lowercase letters, digits or internal hyphens." maxLength={40} disabled={busy} value={name} onChange={e => setName(e.target.value)}/></label><label>Type<Field as="select" name="kind" disabled={busy} value={kind} onChange={e => { setKind(e.target.value); setRows([{ key: "config.json", value: "" }]); }}><option value="configmap">ConfigMap</option><option value="secret">Secret</option></Field></label></>}
    {item && (kind === "configmap"
     ? <button type="button" className="secondary-button" aria-haspopup="dialog" disabled={busy} onClick={() => setValuesOpen(true)}>Edit stored values</button>
     : <label><Field name="replace_data" type="checkbox" disabled={busy} checked={replace} onChange={e => setReplace(e.target.checked)} caption="Replace all stored values"/></label>)}
  {replace && <DataFields rows={rows} onChange={setRows} secret={kind === "secret"} disabled={busy}/>}
   {user.role === "admin" && <label><Field name={`configurations.${name}`} type="checkbox" disabled={busy} checked={global} onChange={e => setGlobal(e.target.checked)} caption="Automatically map to ALL workspaces"/></label>}
   <h3>{global ? "Global mappings" : "Suggested mappings (optional)"}</h3>
   {global && kind === "configmap" && <p className="intro-copy">Global ConfigMaps can also mount files under <code>/usr/local/</code>, except Herdr-managed paths. For a CA certificate, use a <code>.crt</code> file under <code>/usr/local/share/ca-certificates/</code> and run <code>sudo update-ca-certificates</code> from a startup hook.</p>}
   <MappingFields configuration={name} kind={kind} value={mapping} onChange={setMapping} keys={keys} disabled={busy}/>
   {item && !item.ready && <p role="alert">{kind === "configmap" ? "Open Edit stored values to repair this ConfigMap." : "Save again with all values to retry failed provisioning."}</p>}
   <button className="primary-button" disabled={busy || (item && !item.ready && !replace)}>{item ? "Save configuration" : "Create configuration"}</button>
  </Form>
  {valuesOpen && <ConfigMapValuesDialog item={item} api={api} action={action} busy={busy} onClose={() => setValuesOpen(false)}/>}
  </>;
}

function MappingSummary({ mapping }) {
 return <ul>{(mapping.files || []).map(f => <li key={f.path}>
  <code>{f.key}</code> → <code>{f.path}</code>
  {(f.uid != null || f.gid != null) && <> · Owner <code>{f.uid ?? 0}:{f.gid ?? 1001}</code></>}
  {f.mode && <> · Mode <code>{f.mode}</code></>}
 </li>)}{(mapping.env || []).map(e => <li key={e.name}><code>{e.key}</code> → env <code>{e.name}</code></li>)}</ul>;
}

export function ConfigurationsPanel({ user, configurations, api, action, busy }) {
 return <section className="hub-grid">
  <section className="hub-card"><h2>Create ConfigMap or Secret</h2><p className="intro-copy">Private configurations can be mapped only to workspaces owned by their creator. Names are unique across Hub. Admins can apply global mappings to existing and future workspaces.</p><ConfigurationEditor user={user} api={api} action={action} busy={busy}/></section>
  <section className="hub-card"><h2>Configurations ({configurations.length})</h2>
   {configurations.map(item => <ExpandableEntry key={item.name} name={item.name} badge={item.kind} summary={`${item.global ? "All workspaces" : "Private"} · Owner: ${item.owner} · ${item.ready ? "Ready" : "Needs retry"}`}>
    <p>Keys: {item.keys.join(", ")}</p><MappingSummary mapping={item.mapping}/>
    {(user.role === "admin" || (item.owner === user.username && !item.global)) && <>
     <ConfigurationEditor item={item} user={user} api={api} action={action} busy={busy}/>
     <p className="intro-copy">Disable global mapping and detach from workspaces, then wait for old pods to terminate before deletion. Disabling global mapping restarts all affected workspaces.</p>
     <button className="secondary-button" disabled={busy || item.global} onClick={() => { if (confirm(`Delete ${item.kind} ${item.name}?`)) action(() => api(`configurations/${item.name}`, "DELETE")); }}>Delete configuration</button>
    </>}
   </ExpandableEntry>)}
  </section>
 </section>;
}

export function WorkspaceConfigurations({ item, configurations, api, action, busy }) {
 const [selected, setSelected] = useState(""), [mapping, setMapping] = useState(emptyMapping("")), [editing, setEditing] = useState(false);
 const mounted = item.configurations || [], globals = configurations.filter(c => c.global);
 const available = privateConfigurations(configurations, item.owner);
 const config = available.find(c => c.name === selected);
 function choose(name) {
  setSelected(name); setEditing(true);
  setMapping(mounted.find(m => m.configuration === name) || available.find(c => c.name === name)?.mapping || emptyMapping(name));
 }
 return <section><h4>ConfigMaps and Secrets</h4>
  {globals.map(c => <div key={c.name}><strong>{c.name} (admin global mapping)</strong><MappingSummary mapping={c.mapping}/></div>)}
  {mounted.map(m => <div key={m.configuration}><strong>{m.configuration}</strong><MappingSummary mapping={m}/><button className="secondary-button" disabled={busy} onClick={() => choose(m.configuration)}>Edit mapping</button> <button className="secondary-button" disabled={busy} onClick={() => action(() => api(`workspaces/${item.name}/configurations`, "PUT", { configurations: mounted.filter(other => other.configuration !== m.configuration) }))}>Detach</button></div>)}
   <Form action={action} busy={busy} onSubmit={async () => { await api(`workspaces/${item.name}/configurations`, "PUT", { configurations: [...mounted.filter(m => m.configuration !== selected), { ...mapping, configuration: selected }] }); setSelected(""); setEditing(false); }}>
    <label>Private configuration<Field as="select" name={`configurations.${selected}`} required disabled={busy} value={selected} onChange={e => choose(e.target.value)}><option value="">Select a configuration</option>{available.map(c => <option key={c.name} value={c.name}>{c.name} ({c.kind})</option>)}</Field></label>
    {editing && config && <MappingFields configuration={selected} kind={config.kind} value={mapping} onChange={setMapping} keys={config.keys} disabled={busy}/>}
   <p className="intro-copy">Create private configurations in ConfigMaps &amp; Secrets. Mappings are retained when undeployed. Global mappings cannot be overridden. Detach private configurations before transferring ownership; copied secrets in the home disk are not erased.</p>
   <button className="secondary-button" disabled={busy || !config}>Save workspace mapping</button>
   </Form>
 </section>;
}

// Controlled fields inside the create-workspace form, deliberately not a form
// of their own: all attachments are submitted in the initial workspace POST.
export function CreateWorkspaceConfigurations({ owner, configurations, value, onChange, busy }) {
 const available = privateConfigurations(configurations, owner);
 const globals = configurations.filter(item => item.global);
 function toggle(item, checked) {
  onChange(checked ? [...value, initialConfigurationMapping(item)] : value.filter(mapping => mapping.configuration !== item.name));
 }
 return <section>
  <h3>ConfigMaps and Secrets</h3>
  <p className="intro-copy">Select existing private entries owned by {owner || "the workspace owner"}. Edit file paths and environment variables before creating the workspace; attachments are applied on its first start.</p>
  {globals.map(item => <div key={item.name}><strong>{item.name} ({item.kind}, automatic admin global mapping)</strong><MappingSummary mapping={item.mapping}/>{!item.ready && <p role="alert">This global configuration needs repair before workspace creation.</p>}</div>)}
  {available.length === 0 && <p className="intro-copy">No ready private configurations for this owner. Create entries in ConfigMaps &amp; Secrets first, or select a different owner. Global mappings apply automatically.</p>}
  {available.map(item => {
   const mapping = value.find(selected => selected.configuration === item.name);
   return <section key={item.name}>
     <label><Field name={`configurations.${item.name}`} type="checkbox" checked={Boolean(mapping)} disabled={busy || (!mapping && value.length >= 16)} onChange={e => toggle(item, e.target.checked)} caption={`Attach ${item.name} (${item.kind})`}/></label>
     {mapping && <MappingFields configuration={item.name} kind={item.kind} value={mapping} keys={item.keys} disabled={busy} onChange={next => onChange(value.map(selected => selected.configuration === item.name ? next : selected))}/>}
   </section>;
  })}
  {value.filter(mapping => !available.some(item => item.name === mapping.configuration)).map(mapping => <p key={mapping.configuration} role="alert">{mapping.configuration} is no longer available for this owner. <button type="button" className="secondary-button" disabled={busy} onClick={() => onChange(value.filter(selected => selected.configuration !== mapping.configuration))}>Remove attachment</button></p>)}
 </section>;
}
