package main

import (
	"context"
	"fmt"
)

type securityLimits struct {
	CPU           string `json:"cpu"`
	Memory        string `json:"memory"`
	VolumeGi      int    `json:"volume_gi"`
	UserStorageGi int    `json:"user_storage_gi"`
	UserVolumes   int    `json:"user_volumes"`
}

func defaultSecurityLimits() securityLimits {
	return securityLimits{"4", "8Gi", 100, 200, 10}
}

func (v securityLimits) validate() error {
	if _, err := resourceQuantity(v.CPU, true); err != nil {
		return fieldError{"cpu", fmt.Sprintf("Maximum CPU: %s", err)}
	}
	if _, err := resourceQuantity(v.Memory, false); err != nil {
		return fieldError{"memory", fmt.Sprintf("Maximum memory: %s", err)}
	}
	if v.VolumeGi < 1 || v.VolumeGi > 1048576 {
		return fieldError{"volume_gi", "Enter a shared-volume maximum from 1 to 1048576 Gi."}
	}
	if v.UserStorageGi < v.VolumeGi || v.UserStorageGi > 1048576 {
		return fieldError{"user_storage_gi", "Total storage must be at least the maximum shared-volume size and at most 1048576 Gi."}
	}
	if v.UserVolumes < 1 || v.UserVolumes > 1000 {
		return fieldError{"user_volumes", "Enter a maximum from 1 to 1000 volumes per owner."}
	}
	return nil
}

func (v securityLimits) checkResources(r workspaceResources) error {
	for _, p := range []struct {
		value, maximum, name, field string
		cpu                         bool
	}{{r.CPULimit, v.CPU, "CPU", "cpu_limit", true}, {r.MemoryLimit, v.Memory, "memory", "memory_limit", false}} {
		quantity, err := resourceQuantity(p.value, p.cpu)
		if err != nil {
			return fieldError{p.field, fmt.Sprintf("A finite %s limit is required.", p.name)}
		}
		maximum, err := resourceQuantity(p.maximum, p.cpu)
		if err != nil {
			return err
		}
		if quantity.Cmp(maximum) > 0 {
			return fieldError{p.field, fmt.Sprintf("%s limit exceeds the administrator maximum of %s.", p.name, p.maximum)}
		}
	}
	return nil
}

func (a *application) securityLimits(ctx context.Context) (securityLimits, error) {
	var limits securityLimits
	err := a.db.QueryRow(ctx, `SELECT security_limits FROM hub_resource_defaults WHERE id=1`).Scan(&limits)
	return limits, err
}

// Called under the API mutation lock. Include workspace homes in the owner's
// storage budget, and exclude the volume being retried or expanded.
func (a *application) checkStorageBudget(ctx context.Context, owner, name, size string) error {
	limits, err := a.securityLimits(ctx)
	if err != nil {
		return err
	}
	requested, err := storageGi(size)
	if err != nil {
		return err
	}
	if requested > limits.VolumeGi {
		return fieldError{"storage_size", fmt.Sprintf("Volume size exceeds the administrator maximum of %d Gi.", limits.VolumeGi)}
	}
	rows, err := a.db.Query(ctx, `SELECT storage_size FROM shared_volumes WHERE owner=$1 AND name<>$2 UNION ALL SELECT storage_size FROM workspaces WHERE owner=$1`, owner, name)
	if err != nil {
		return err
	}
	defer rows.Close()
	total := int64(requested)
	for rows.Next() {
		var s string
		if err = rows.Scan(&s); err != nil {
			return err
		}
		if s == "" {
			s = a.kube.storageSize
		}
		gi, e := storageGi(s)
		if e != nil {
			return e
		}
		total += int64(gi)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if total > int64(limits.UserStorageGi) {
		return fieldError{"storage_size", fmt.Sprintf("This size exceeds the owner's total storage budget of %d Gi.", limits.UserStorageGi)}
	}
	var count int
	if err = a.db.QueryRow(ctx, `SELECT count(*) FROM shared_volumes WHERE owner=$1 AND name<>$2`, owner, name).Scan(&count); err != nil {
		return err
	}
	if count >= limits.UserVolumes {
		return fmt.Errorf("owner shared-volume maximum of %d exceeded", limits.UserVolumes)
	}
	return nil
}
