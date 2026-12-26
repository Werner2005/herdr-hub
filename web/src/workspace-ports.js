export function portDraftError(name, protocol, port, mappings = []) {
 if (!/^[a-z]([a-z0-9-]*[a-z0-9])?$/.test(name) || name.length > 40) {
  return { field: "name", message: "Use a lowercase DNS-label name, at most 40 characters." };
 }
 if (!["HTTP", "TCP", "UDP"].includes(protocol)) {
  return { field: "protocol", message: "Choose HTTP, TCP or UDP." };
 }
 const number = Number(port);
 if (!Number.isInteger(number) || number < 1 || number > 65535) {
  return { field: "internal_port", message: "Enter a port from 1 to 65535." };
 }
 if ([2222, 7317].includes(number)) {
  return { field: "internal_port", message: "Built-in SSH and web ports (2222 and 7317) cannot be exported." };
 }
 if (mappings.some(mapping => mapping.name === name)) {
  return { field: "name", message: "This export name already exists. Choose a different name or remove the existing export first." };
 }
 if (mappings.length >= 16) {
  return { message: "A workspace can have up to 16 exports. Remove an existing export before adding another." };
 }
 return null;
}
