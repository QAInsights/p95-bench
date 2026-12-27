const names = new Map([
  ['anthropic', 'Anthropic'], ['deepseek', 'DeepSeek'], ['gemini', 'Google'],
  ['meta', 'Meta'], ['mistral', 'Mistral'], ['openai', 'OpenAI'], ['qwen', 'Qwen'],
  ['kimi', 'Kimi'],
  ['thinkingmachines', 'Thinking Machines'], ['subq', 'SubQ'],
]);

export const providerName = provider => names.get(provider) ?? provider;
