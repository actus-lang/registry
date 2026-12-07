/** What a handler learns about the request, for the log line of [P15]. */
export interface RequestContext {
  accountId?: number;
  package?: string;
  version?: string;
}
