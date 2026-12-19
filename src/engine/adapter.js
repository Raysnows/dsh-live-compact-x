export const STOCK_ENGINE = "@deepseek-ai/dsh-compaction-basic";

export const loadBase = () => import("@deepseek-ai/dsh-compaction-basic");

export const loadCompaction = () => import("@deepseek-ai/dsh-compaction");

export const loadLlm = () => import("@deepseek-ai/dsh-llm");

export const loadSchema = () => import("@deepseek-ai/schemastery");
