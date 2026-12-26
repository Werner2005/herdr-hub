package main

import (
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5/pgconn"
)

// fieldError identifies the editable control responsible for a validation failure.
// Field identifiers for repeated controls include the row or entry identity.
type fieldError struct {
	field   string
	message string
}

func (e fieldError) Error() string { return e.message }

func writeFieldError(w http.ResponseWriter, status int, field, message string) {
	writeJSON(w, status, map[string]string{"error": message, "field": field})
}

func writeValidationError(w http.ResponseWriter, status int, err error) {
	var field fieldError
	if errors.As(err, &field) {
		writeFieldError(w, status, field.field, err.Error())
		return
	}
	writeError(w, status, err.Error())
}

func violatesConstraint(err error, code, name string) bool {
	var constraint *pgconn.PgError
	return errors.As(err, &constraint) && constraint.Code == code && constraint.ConstraintName == name
}
