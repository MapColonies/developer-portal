/**
 * Must match the label line the engine writes above a Suggested request's fenced block: "Suggested request (checked
 * against the <spec title> OpenAPI spec)" or "Suggested request (not checked: built from a documented example)".
 */
const SUGGESTED_REQUEST_LABEL = /^Suggested request \([^\n]*\):?$/;

export function isSuggestedRequestLabel(text: string): boolean {
  return SUGGESTED_REQUEST_LABEL.test(text.trim());
}
