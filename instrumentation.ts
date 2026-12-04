// Runs once when the server starts. Makes "stop" a CLEAN shutdown so the embedded database is
// never left half-written. The desktop app keeps a pipe open to the server's input and quits by
// closing it (SITEAGENT_SHUTDOWN_ON_STDIN_CLOSE=1); a force-stopped app closes the pipe too.
// It imports nothing from the app: it reads the open database lib/db.ts keeps on the process.
type Closable = { close(): Promise<void> };

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.SITEAGENT_SHUTDOWN_ON_STDIN_CLOSE !== "1") return;
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    try {
      const open = (globalThis as { __fafDb__?: Promise<Closable> }).__fafDb__;
      if (open) await Promise.race([(await open).close(), new Promise((r) => setTimeout(r, 25000))]);
    } catch {}
    process.exit(0);
  };
  process.stdin.on("end", () => void stop());
  process.stdin.on("close", () => void stop());
  process.stdin.on("error", () => void stop());
  process.stdin.resume();
}
