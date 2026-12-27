import React, { useState } from "react";
import { Field, Form } from "./form.jsx";

const limitFields = [
  ["max_workloads", "Maximum workloads", 100],
  ["cpu", "Total CPU (cores or millicores)"],
  ["memory", "Total memory (e.g. 4Gi)"],
  ["storage_gi", "Total storage (Gi)", 1048576],
  ["max_volumes", "Maximum volumes", 100],
];

export function WorkspaceWorkloads({ item, admin, api, action, busy }) {
  const [settings, setSettings] = useState(null);
  const endpoint = `workspaces/${item.name}/workload-settings`;
  const disabled = busy || ["deleting", "undeploying"].includes(item.status);

  async function save(change) {
    setSettings(await api(endpoint, "PUT", change));
  }

  return <details onToggle={event => {
    if (event.currentTarget.open) action(async () => setSettings(await api(endpoint)));
  }}>
    <summary>Workload access</summary>
    {!settings ? <p className="intro-copy">Workload settings are loading.</p> : <>
      {!settings.available && <p className="intro-copy">The Hub administrator has disabled workload access for this installation.</p>}
      {settings.available && settings.budget.enabled && <p className="intro-copy" role="status">
        {!settings.managed ? "Enabled with a manually issued credential. Switch to managed access to have the Hub provide the credential." :
          item.status === "undeployed" ? "The Hub will provide the scoped credential when this workspace is deployed." :
          settings.credential_ready ? <>The Hub supplies the workload-only credential. Run <code>herdr-hub ps</code> in the workspace.</> :
          "The Hub is provisioning the workload-only credential. It will appear automatically in the workspace."}
      </p>}
      <div className="hub-actions">
        {(!settings.managed || !settings.budget.enabled) && <button type="button" className="secondary-button"
          disabled={disabled || !settings.available || !item.owner} onClick={() => action(() => save({enabled: true}))}>
          {settings.budget.enabled ? "Use a managed credential" : "Enable workload access"}
        </button>}
        {settings.budget.enabled && <button type="button" className="secondary-button" disabled={disabled}
          onClick={() => action(() => save({enabled: false}))}>Disable workload access</button>}
      </div>
      {admin ? <Form action={action} busy={busy} onSubmit={form => {
        const limits = Object.fromEntries(limitFields.map(([name, , max]) => {
          const value = form.elements.namedItem(name).value;
          return [name, max ? Number(value) : value];
        }));
        return save({limits});
      }}>
        <h4>Workload limits</h4>
        {limitFields.map(([name, label, max]) => <label key={`${name}:${settings.budget[name]}`}>{label}
          <Field name={name} defaultValue={settings.budget[name]} required disabled={disabled}
            {...(max ? {type: "number", min: 1, max} : {maxLength: 32})}/>
        </label>)}
        <button className="secondary-button" disabled={disabled}>Save workload limits</button>
      </Form> : <p className="intro-copy">
        Limits: {settings.budget.max_workloads} workloads, {settings.budget.cpu} CPU, {settings.budget.memory} memory,
        {" "}{settings.budget.storage_gi} Gi storage, {settings.budget.max_volumes} volumes.
      </p>}
    </>}
  </details>;
}
