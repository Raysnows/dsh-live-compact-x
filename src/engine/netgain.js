const CHARS_PER_TOKEN = 3.5;

export function estimateCardTokens(cardText, charsPerToken = CHARS_PER_TOKEN) {
  const chars = typeof cardText === "string" ? cardText.length : 0;
  return Math.ceil(chars / charsPerToken);
}

export function netGainTooSmall(spanTokens, cardText, minNetGain) {
  const threshold = Number.isFinite(minNetGain) ? minNetGain : 0;
  if (threshold <= 0) return false;
  const net = (spanTokens || 0) - estimateCardTokens(cardText);
  return net < threshold;
}
