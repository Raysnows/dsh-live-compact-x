export const HOST_CONTEXT_KINDS = new Set([
  "time-context", // 时间戳快照
  "runtime-context", // 运行环境快照
  "skill-catalog", // 技能目录
  "subagent-settled", // 子代理完成通知
  "tool-jobs", // 后台任务通知
  "verify-gate", // 校验提醒
  "ptc-mode", // PTC 工具结果（图片/文件内容）被包成 user 消息
]);

const FORMS = new Set(["snapshot", "catalog", "notice"]);

export function hostContextNotice(event, source) {
  if (event?.type !== "user/message") return false;
  const kind = source?.kind;
  if (!HOST_CONTEXT_KINDS.has(kind)) return false;
  if (source?.form === undefined) return true;
  return FORMS.has(source.form);
}
