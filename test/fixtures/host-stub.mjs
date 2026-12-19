export class BasicCompactionEngine {
  constructor(ctx, config) { this.ctx = ctx; this.config = config; }
}
export const CompactionId = (value) => value;
export const toolPairingBalancedBefore = (session, seq) => (typeof session?.__pairingBefore === "function" ? session.__pairingBefore(seq) : true);
export const toolPairingBalancedAfter = (session, seq) => (typeof session?.__pairingAfter === "function" ? session.__pairingAfter(seq) : true);
export const createUserMessage = (value) => value;
