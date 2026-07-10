/**
 * Returns the backend API base URL.
 * Always evaluated client-side so window.location.hostname is available.
 * This makes the dashboard work on any device on the local network.
 */
export function getApiBase(): string {
  if (typeof window === "undefined") return "http://localhost:8000";
  return `http://${window.location.hostname}:8000`;
}
