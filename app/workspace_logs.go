package main

import (
	"math"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

func workspaceLogsEnabled() bool {
	return env("WORKSPACE_LOGS_ENABLED", "false") == "true"
}

func newerWorkspacePod(pod, current object) bool {
	if current == nil {
		return true
	}
	meta, _ := pod["metadata"].(object)
	old, _ := current["metadata"].(object)
	created, _ := meta["creationTimestamp"].(string)
	oldCreated, _ := old["creationTimestamp"].(string)
	name, _ := meta["name"].(string)
	oldName, _ := old["name"].(string)
	return created > oldCreated || (created == oldCreated && name > oldName)
}

func workspaceRestartCount(pod object) *int32 {
	status, _ := pod["status"].(object)
	for _, container := range objects(status["containerStatuses"]) {
		if container["name"] == "herdr" {
			n, ok := container["restartCount"].(float64)
			if ok && n >= 0 && n <= math.MaxInt32 && n == math.Trunc(n) {
				count := int32(n)
				return &count
			}
		}
	}
	return nil
}

var workspacePodName = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*[a-z0-9]$`)

func currentWorkspaceLogPod(pods []any, workspace string) object {
	var current object
	for _, pod := range objects(pods) {
		meta, _ := pod["metadata"].(object)
		labels, _ := meta["labels"].(object)
		name, _ := meta["name"].(string)
		status, _ := pod["status"].(object)
		if labels["app.kubernetes.io/managed-by"] != "herdr-hub" || labels["herdr-hub/workspace"] != workspace ||
			meta["deletionTimestamp"] != nil || status["phase"] == "Succeeded" || status["phase"] == "Failed" ||
			!strings.HasPrefix(name, resourceName(workspace)+"-") || !workspacePodName.MatchString(name) {
			continue
		}
		if newerWorkspacePod(pod, current) {
			current = pod
		}
	}
	return current
}

func (a *application) workspaceLogs(w http.ResponseWriter, r *http.Request, name string) {
	if !workspaceLogsEnabled() {
		writeError(w, 404, "workspace logs are disabled")
		return
	}
	ctx := r.Context()
	item, err := a.load(ctx, name)
	u := currentUser(r)
	if err != nil || (u.Role != "admin" && item.Owner != u.Username) {
		writeError(w, 404, "workspace not found")
		return
	}
	// Ownership transfer stops and waits for all old workspace Pods under
	// the same lock before updating the owner.
	switch item.Status {
	case "deleting", "undeploying", "undeployed":
		writeError(w, 409, "workspace has no accessible running pod")
		return
	}
	pods, err := a.kube.sharedPods(ctx)
	if err != nil {
		writeError(w, 502, "workspace pods unavailable")
		return
	}
	pod := currentWorkspaceLogPod(pods, name)
	if pod == nil {
		writeError(w, 409, "no workspace pod available yet")
		return
	}
	meta := pod["metadata"].(object)
	podName := meta["name"].(string)
	previous := r.URL.Query().Get("previous") == "true"
	query := url.Values{"container": {"herdr"}, "limitBytes": {"262144"}, "tailLines": {"2000"}}
	if previous {
		query.Set("previous", "true")
	}
	logs, status, err := a.kube.podLogs(ctx, podName, query, 256<<10)
	if err != nil {
		switch status {
		case 400, 404:
			if previous {
				writeError(w, 404, "no previous container logs available for this pod")
			} else {
				writeError(w, 409, "workspace container logs are not available yet")
			}
		default:
			writeError(w, 502, "workspace logs unavailable")
		}
		return
	}
	writeJSON(w, 200, object{"logs": logs, "pod": podName})
}
