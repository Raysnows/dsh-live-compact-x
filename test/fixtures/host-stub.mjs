export class BasicCompactionEngine {
  constructor(ctx, config) {
    this.ctx = ctx;
    this.config = config;
    // 模拟 DSH 0.4 BasicCompactionEngine 注册的 compactionAnsweredRoute 投影。
    this.answeredRoute = Promise.resolve({
      stateOf: (session) => {
        const events = typeof session?.snapshotEvents === "function" ? session.snapshotEvents() : [];
        for (let index = events.length - 1; index >= 0; index -= 1) {
          const event = events[index];
          if (event?.type !== "assistant/message") continue;
          const source = event.data?.message?.source;
          if (source?.provider && source?.model) return { provider: source.provider, model: source.model };
          return { provider: "synthetic", model: "synthetic-model" };
        }
        return null;
      },
    });
  }
}
export const CompactionId = (value) => value;
export const toolPairingBalancedBefore = (session, seq) => (typeof session?.__pairingBefore === "function" ? session.__pairingBefore(seq) : true);
export const toolPairingBalancedAfter = (session, seq) => (typeof session?.__pairingAfter === "function" ? session.__pairingAfter(seq) : true);
export const createUserMessage = (value) => value;
