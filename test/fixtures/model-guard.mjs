/**
 * 静态夹具：还原 2ad2e7c4#107465（模型摘要大卡）同一 span 的 10 条用户消息结构。
 * 7 条 987 字 goal_round + runtime-context 1034 字 + time-context 291/292 字；
 * 重点：最旧的 seq 106190 不能在模型摘要护栏里被截断或丢弃。
 */
const fit = (text, length) => {
  const base = text.repeat(Math.ceil(length / text.length));
  return base.slice(0, length);
};

export const KEY_GOAL_SEQ = 106190;
export const KEY_GOAL_TEXT = fit(
  "<goal_round> Objective: \"TideMem 下一阶段（关键旧用户目标 keep-106190-full）：保留版本号与硬约束，不直接训练。\" ",
  987,
);

const goal = (seq) => ({
  role: "user",
  seq,
  source: { kind: "goal" },
  content: [{ type: "text", text: seq === KEY_GOAL_SEQ ? KEY_GOAL_TEXT : fit(`<goal_round>\nObjective: "TideMem 第 ${seq} 轮目标。` + "\n", 987) }],
});
const notice = (seq, kind, length) => ({
  role: "user",
  seq,
  source: { kind },
  content: [{ type: "text", text: fit(`<${kind}> seq ${seq}：当前会话与时间上下文，不是新指令。\n`, length) }],
});

export const MODEL_GUARD_MESSAGES = [
  goal(106190),
  notice(106191, "runtime-context", 1034),
  goal(106219),
  notice(106244, "time-context", 291),
  goal(106454),
  goal(106681),
  goal(106902),
  goal(107069),
  goal(107199),
  notice(107305, "time-context", 292),
];
