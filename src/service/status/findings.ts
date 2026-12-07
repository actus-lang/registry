/** One finding of the check `verify`, as the status endpoint reports it ([P4]). */
export interface StatusFinding {
  readonly code: string;
  readonly message: string;
}

const FINDING = /^([A-Z][A-Z0-9_]*): ([\s\S]*)$/;

/**
 * The check writes each finding as the annotation `<CODE>: <message>`. The code is the text before
 * the first `:`; an annotation in another form is reported whole under the code `CHECK_FAILED`.
 */
export function findingFromAnnotation(annotation: string): StatusFinding {
  const text = annotation.startsWith("::error::") ? annotation.slice("::error::".length) : annotation;
  const match = FINDING.exec(text.trim());
  if (match?.[1] === undefined || match[2] === undefined) return { code: "CHECK_FAILED", message: text.trim() };
  return { code: match[1], message: match[2] };
}
