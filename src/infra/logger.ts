type LogLevel = "info" | "warn" | "error";
type Stream = { write: (s: string) => unknown };

export type Logger = {
  info: (event: string, fields?: Record<string, unknown>) => void;
  warn: (event: string, fields?: Record<string, unknown>) => void;
  error: (event: string, fields?: Record<string, unknown>) => void;
};

export function createLogger(opts: { stream?: Stream; now?: () => Date } = {}): Logger {
  const stream = opts.stream ?? process.stderr;
  const now = opts.now ?? (() => new Date());
  function emit(level: LogLevel, event: string, fields: Record<string, unknown> = {}): void {
    const line = JSON.stringify({ ts: now().toISOString(), level, event, ...fields });
    stream.write(line + "\n");
  }
  return {
    info: (event, fields) => emit("info", event, fields),
    warn: (event, fields) => emit("warn", event, fields),
    error: (event, fields) => emit("error", event, fields),
  };
}
