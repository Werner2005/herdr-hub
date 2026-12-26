import React, { createContext, useContext, useId, useLayoutEffect, useRef, useState } from "react";

const FormError = createContext(null);

export function Form({ action, busy, onSubmit, children, ...props }) {
 const form = useRef(null);
 const focusedError = useRef(null);
 const revision = useRef(0);
 const [error, setError] = useState(null);
 useLayoutEffect(() => {
  if (busy || !error?.field || focusedError.current === error) return;
  const control = form.current.elements.namedItem(error.field);
  if (control instanceof HTMLElement && !control.matches(":disabled")) {
   focusedError.current = error;
   control.focus();
  }
 }, [busy, error]);

 function clearError() {
  revision.current++;
  setError(null);
 }

 function submit(event) {
  event.preventDefault();
  if (busy) return;
  const element = event.currentTarget;
  const submittedRevision = revision.current;
  setError(null);
  action(() => onSubmit(element), error => {
   if (!element.isConnected) return false;
   const input = revision.current === submittedRevision && error.field && element.elements.namedItem(error.field);
   setError({ message: error.message, field: input instanceof HTMLElement ? error.field : null });
   return true;
  });
 }

 return <form {...props} ref={form} onSubmit={submit}
  onChangeCapture={clearError}
  onClickCapture={event => {
   // Row add/remove buttons can change the meaning of a field name.
   if (event.target.closest('button[type="button"]')) clearError();
  }}
  onInvalidCapture={clearError}>
  <FormError.Provider value={error}>
   {children}
   {error && <p className="error-banner form-error" role="alert">{error.message}</p>}
  </FormError.Provider>
 </form>;
}

export function Field({ as: Control = "input", name, inputRef, caption, ...props }) {
 const error = useContext(FormError);
 const id = useId();
 const invalid = Boolean(name && name === error?.field);
 const describedBy = [props["aria-describedby"], invalid ? id : null].filter(Boolean).join(" ");
 return <>
  <Control {...props} ref={inputRef} name={name} aria-invalid={invalid || undefined} aria-describedby={describedBy || undefined}/>
  {caption}
  {invalid && <span className="field-error" id={id} role="alert">{error.message}</span>}
 </>;
}
