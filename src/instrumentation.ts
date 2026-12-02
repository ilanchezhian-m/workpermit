export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.DISABLE_SCHEDULER !== "true" &&
    process.env.NODE_ENV !== "test"
  ) {
    const { startBackgroundScheduler } = await import("./lib/scheduler");
    startBackgroundScheduler();
  }
}
