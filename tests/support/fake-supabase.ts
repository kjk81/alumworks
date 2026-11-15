// A recording, scriptable stand-in for a supabase-js client (user or service role).
// Every rpc() and from() chain is recorded in order; responses come from handlers you register.

export type PgError = { message: string; code?: string };
export type Res<T = unknown> = { data: T; error: PgError | null };

export const ok = <T>(data: T): Res<T> => ({ data, error: null });
export const fail = (message: string): Res<null> => ({ data: null, error: { message } });

export type Call = { op: string; args: unknown[] };

export type Query = {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete";
  /** Columns from select(), including a select() chained after a mutation. */
  columns: string | null;
  payload: unknown;
  options: unknown;
  /** eq / neq / in / is / gt / gte / lt / lte / like / ilike / textSearch / match / contains / overlaps / not / or / filter */
  filters: Call[];
  /** order / limit / range / returns */
  modifiers: Call[];
  single: "single" | "maybeSingle" | null;
};

export type RpcCall = { name: string; args: Record<string, unknown> | undefined };
export type LogEntry = { kind: "rpc"; call: RpcCall } | { kind: "query"; query: Query };

type RpcHandler = Res | ((args: Record<string, unknown> | undefined, call: RpcCall) => Res | Promise<Res>);
type TableHandler = Res | ((q: Query) => Res | Promise<Res> | undefined);

const FILTERS = ["eq", "neq", "in", "is", "gt", "gte", "lt", "lte", "like", "ilike", "textSearch", "match", "contains", "overlaps", "not", "or", "filter"];
const MODIFIERS = ["order", "limit", "range", "returns", "abortSignal"];

/** Value of the first filter `op` on `column`, e.g. filterValue(q, "eq", "id"). */
export const filterValue = (q: Query, op: string, column: string) => q.filters.find((f) => f.op === op && f.args[0] === column)?.args[1];

export class FakeSupabase {
  readonly log: LogEntry[] = [];
  private rpcs = new Map<string, RpcHandler>();
  private tables = new Map<string, TableHandler[]>();
  user: { id: string; email?: string } | null = null;
  exchangeError: PgError | null = null;

  /** Script an RPC. Pass a response or a function of the args. Later calls replace earlier ones. */
  onRpc(name: string, handler: RpcHandler) {
    this.rpcs.set(name, handler);
    return this;
  }

  failRpc(name: string, message: string) {
    return this.onRpc(name, fail(message));
  }

  /**
   * Script a table. Handlers are tried newest first; a function returning undefined falls through to older handlers,
   * so tests can stack a specific case (e.g. only `insert`) on top of a general one.
   */
  onTable(table: string, handler: TableHandler) {
    this.tables.set(table, [handler, ...(this.tables.get(table) ?? [])]);
    return this;
  }

  rpcCalls(name?: string): RpcCall[] {
    return this.log.flatMap((e) => (e.kind === "rpc" && (!name || e.call.name === name) ? [e.call] : []));
  }

  queries(table?: string, action?: Query["action"]): Query[] {
    return this.log.flatMap((e) => (e.kind === "query" && (!table || e.query.table === table) && (!action || e.query.action === action) ? [e.query] : []));
  }

  /** Compact timeline like ["rpc:my_profile_id", "update:profiles"] for order assertions. */
  timeline(): string[] {
    return this.log.map((e) => (e.kind === "rpc" ? `rpc:${e.call.name}` : `${e.query.action}:${e.query.table}`));
  }

  // ---------- the supabase-js surface used by the app ----------

  rpc = (name: string, args?: Record<string, unknown>) => {
    const call: RpcCall = { name, args };
    this.log.push({ kind: "rpc", call });
    const h = this.rpcs.get(name);
    const run = async (): Promise<Res> => (h === undefined ? ok(null) : typeof h === "function" ? h(args, call) : h);
    return thenable(run);
  };

  from = (table: string) => {
    const q: Query = { table, action: "select", columns: null, payload: undefined, options: undefined, filters: [], modifiers: [], single: null };
    let logged = false;
    const builder: Record<string, unknown> = {};
    const chain = (fn: (...a: unknown[]) => void) => (...a: unknown[]) => {
      fn(...a);
      return builder;
    };
    const resolve = async (): Promise<Res> => {
      if (!logged) {
        this.log.push({ kind: "query", query: q });
        logged = true;
      }
      for (const h of this.tables.get(table) ?? []) {
        const r = typeof h === "function" ? await h(q) : h;
        if (r !== undefined) return r;
      }
      return ok(q.action === "select" && !q.single ? [] : null);
    };
    builder.select = chain((cols, opts) => {
      q.columns = (cols as string | undefined) ?? "*";
      if (q.action === "select") q.options = opts;
    });
    for (const action of ["insert", "update", "upsert", "delete"] as const) {
      builder[action] = chain((payload, options) => {
        q.action = action;
        q.payload = action === "delete" ? undefined : payload;
        q.options = action === "delete" ? payload : options;
      });
    }
    for (const op of FILTERS) builder[op] = chain((...args) => q.filters.push({ op, args }));
    for (const op of MODIFIERS) builder[op] = chain((...args) => q.modifiers.push({ op, args }));
    builder.single = chain(() => (q.single = "single"));
    builder.maybeSingle = chain(() => (q.single = "maybeSingle"));
    builder.then = (onOk: (r: Res) => unknown, onErr?: (e: unknown) => unknown) => resolve().then(onOk, onErr);
    return builder as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- stands in for every supabase-js builder type
  };

  auth = {
    getUser: async () => ({ data: { user: this.user }, error: null }),
    exchangeCodeForSession: async (code: string) => {
      this.log.push({ kind: "rpc", call: { name: "auth.exchangeCodeForSession", args: { code } } });
      return { data: {}, error: this.exchangeError };
    },
  };
}

function thenable(run: () => Promise<Res>) {
  let p: Promise<Res> | undefined;
  const get = () => (p ??= run());
  return {
    then: (onOk: (r: Res) => unknown, onErr?: (e: unknown) => unknown) => get().then(onOk, onErr),
    // rpc() results are filter builders in supabase-js; reads chain these occasionally.
    single() {
      return this;
    },
    maybeSingle() {
      return this;
    },
  };
}
