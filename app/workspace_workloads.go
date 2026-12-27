package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

const workspaceWorkloadTokenKey = "workload-token"

type workloadSettings struct {
	Available       bool        `json:"available"`
	Managed         bool        `json:"managed"`
	CredentialReady bool        `json:"credential_ready"`
	Budget          childBudget `json:"budget"`
}

func (a *application) managedWorkloadsAvailable() bool {
	return workloadsEnabled() && a.kube.workspaceHubURL != ""
}

func (a *application) loadWorkloadSettings(ctx context.Context, parent, owner string) (workloadSettings, error) {
	settings := workloadSettings{Available: a.managedWorkloadsAvailable(), Budget: defaultChildBudget()}
	err := a.db.QueryRow(ctx, `SELECT b.budget,b.managed,EXISTS(
 SELECT 1 FROM hub_child_tokens t WHERE t.parent=b.parent AND t.owner=$2 AND t.expires_at='infinity'
 ) FROM hub_child_access b WHERE b.parent=$1`, parent, owner).Scan(&settings.Budget, &settings.Managed, &settings.CredentialReady)
	if errors.Is(err, pgx.ErrNoRows) {
		err = nil
	}
	settings.CredentialReady = settings.CredentialReady && settings.Available && settings.Managed && settings.Budget.Enabled
	return settings, err
}

func (a *application) workspaceWorkloadSettings(w http.ResponseWriter, r *http.Request, parent string) {
	ctx := r.Context()
	user := currentUser(r)
	var owner, state string
	if err := a.db.QueryRow(ctx, `SELECT owner,status FROM workspaces WHERE name=$1`, parent).Scan(&owner, &state); err != nil || (user.Role != "admin" && user.Username != owner) {
		writeError(w, 404, "workspace not found")
		return
	}
	settings, err := a.loadWorkloadSettings(ctx, parent, owner)
	if err != nil {
		writeError(w, 500, "could not load workload settings")
		return
	}
	if r.Method == "GET" {
		writeJSON(w, 200, settings)
		return
	}
	if r.Method != "PUT" {
		writeError(w, 405, "method not allowed")
		return
	}
	if state == "deleting" || state == "undeploying" {
		writeError(w, 409, "finish workspace cleanup first")
		return
	}
	var input struct {
		Enabled *bool        `json:"enabled"`
		Limits  *childLimits `json:"limits"`
	}
	if !decodeChild(w, r, &input) {
		return
	}
	if (input.Enabled == nil) == (input.Limits == nil) {
		writeError(w, 400, "provide either enabled or limits")
		return
	}
	if input.Limits != nil {
		if user.Role != "admin" {
			writeError(w, 403, "admin required to configure workload limits")
			return
		}
		budget := childBudget{Enabled: settings.Budget.Enabled, childLimits: *input.Limits}
		if err = budget.validate(); err != nil {
			writeError(w, 400, err.Error())
			return
		}
		if err = a.checkChildBudget(ctx, parent, budget, nil, 0, 0); err != nil {
			writeError(w, 409, err.Error())
			return
		}
		settings.Budget = budget
	} else {
		if *input.Enabled && (!settings.Available || owner == "") {
			writeError(w, 409, "workload access requires an owned workspace and an enabled Hub workload API")
			return
		}
		settings.Budget.Enabled = *input.Enabled
	}
	enableManaged := input.Enabled != nil || settings.Managed
	revoke := input.Enabled != nil && (!settings.Managed || !*input.Enabled)
	// Change the access mode and invalidate a replaced credential atomically.
	_, err = a.db.Exec(ctx, `WITH saved AS (
 INSERT INTO hub_child_access(parent,budget,managed) VALUES($1,$2,$3)
 ON CONFLICT(parent) DO UPDATE SET budget=excluded.budget,managed=excluded.managed RETURNING parent
 ) DELETE FROM hub_child_tokens WHERE parent IN (SELECT parent FROM saved) AND $4`, parent, settings.Budget, enableManaged, revoke)
	if err != nil {
		writeError(w, 500, "could not save workload settings")
		return
	}
	if enableManaged {
		// The controller retries failed Kubernetes operations; the saved
		// setting, including an immediate revocation, remains authoritative.
		_ = a.syncWorkspaceWorkloadToken(ctx, parent)
	}
	settings, err = a.loadWorkloadSettings(ctx, parent, owner)
	if err != nil {
		writeError(w, 500, "settings saved but could not reload status")
		return
	}
	writeJSON(w, 200, settings)
}

// Called with the Hub mutation lock. A managed token is bound to the workspace
// owner and retained only while enabled. Its plaintext lives in the runtime Secret.
func (a *application) syncWorkspaceWorkloadToken(ctx context.Context, parent string) error {
	var owner, state, hash string
	var enabled bool
	err := a.db.QueryRow(ctx, `SELECT w.owner,w.status,(b.budget->>'enabled')::boolean,COALESCE(t.hash,'')
 FROM hub_child_access b JOIN workspaces w ON w.name=b.parent
 LEFT JOIN hub_child_tokens t ON t.parent=b.parent AND t.owner=w.owner AND t.expires_at='infinity'
 WHERE b.parent=$1 AND b.managed`, parent).Scan(&owner, &state, &enabled, &hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if !a.managedWorkloadsAvailable() || !enabled || owner == "" || state == "deleting" || state == "undeploying" || state == "undeployed" {
		return a.revokeWorkspaceWorkloadToken(ctx, parent)
	}

	encoded, err := a.kube.updateWorkspaceWorkloadToken(ctx, parent, func(current string) (string, error) {
		raw, err := base64.StdEncoding.DecodeString(current)
		if err == nil && validChildToken(string(raw)) && sessionHash(string(raw)) == hash {
			return current, nil
		}
		token, err := newChildToken()
		return base64.StdEncoding.EncodeToString([]byte(token)), err
	})
	if err != nil {
		return err
	}
	if encoded == "" {
		// An absent runtime Secret is never recreated by this controller.
		_, err = a.db.Exec(ctx, `DELETE FROM hub_child_tokens WHERE parent=$1`, parent)
		return err
	}
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return err
	}
	if sessionHash(string(raw)) == hash {
		return nil
	}
	_, err = a.db.Exec(ctx, `INSERT INTO hub_child_tokens(parent,owner,hash,expires_at) VALUES($1,$2,$3,'infinity')
 ON CONFLICT(parent) DO UPDATE SET owner=excluded.owner,hash=excluded.hash,expires_at=excluded.expires_at`, parent, owner, sessionHash(string(raw)))
	return err
}

func (a *application) revokeWorkspaceWorkloadToken(ctx context.Context, parent string) error {
	if _, err := a.db.Exec(ctx, `DELETE FROM hub_child_tokens WHERE parent=$1`, parent); err != nil {
		return err
	}
	var managed bool
	if err := a.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM hub_child_access WHERE parent=$1 AND managed)`, parent).Scan(&managed); err != nil || !managed {
		return err
	}
	_, err := a.kube.updateWorkspaceWorkloadToken(ctx, parent, func(string) (string, error) { return "", nil })
	return err
}

func (k *kubernetes) updateWorkspaceWorkloadToken(ctx context.Context, parent string, desired func(string) (string, error)) (string, error) {
	name := resourceName(parent)
	for attempt := 0; attempt < 5; attempt++ {
		secret, status, err := k.call(ctx, "GET", "secrets", name, nil)
		if status == http.StatusNotFound {
			return "", nil
		}
		if err != nil {
			return "", err
		}
		meta, _ := secret["metadata"].(object)
		labels, _ := meta["labels"].(object)
		if meta["deletionTimestamp"] != nil || labels["app.kubernetes.io/managed-by"] != "herdr-hub" || labels["herdr-hub/workspace"] != parent {
			return "", fmt.Errorf("workspace Secret is unmanaged or deleting")
		}
		data, _ := secret["data"].(object)
		if data == nil {
			return "", fmt.Errorf("workspace Secret data missing")
		}
		current, _ := data[workspaceWorkloadTokenKey].(string)
		value, err := desired(current)
		if err != nil || current == value {
			return value, err
		}
		if value == "" {
			delete(data, workspaceWorkloadTokenKey)
		} else {
			data[workspaceWorkloadTokenKey] = value
		}
		_, status, err = k.call(ctx, "PUT", "secrets", name, secret)
		if status != http.StatusConflict {
			return value, err
		}
	}
	return "", fmt.Errorf("workspace Secret changed concurrently; retry")
}

func (a *application) reconcileWorkspaceWorkloadTokens(ctx context.Context) error {
	rows, err := a.db.Query(ctx, `SELECT parent FROM hub_child_access WHERE managed ORDER BY parent`)
	if err != nil {
		return err
	}
	parents, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	var failures []error
	for _, parent := range parents {
		err := func() error {
			ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
			defer cancel()
			if err := a.mu.lock(ctx); err != nil {
				return err
			}
			defer a.mu.unlock()
			return a.syncWorkspaceWorkloadToken(ctx, parent)
		}()
		if err != nil {
			failures = append(failures, fmt.Errorf("workspace %s: %w", parent, err))
		}
	}
	return errors.Join(failures...)
}

func (a *application) runWorkspaceWorkloadUpdates(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		if err := a.reconcileWorkspaceWorkloadTokens(ctx); err != nil {
			log.Printf("workspace workload credential reconciliation pending: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
