export interface BotIdentityLike {
  role: string;
  isBot: boolean;
}

export function isAgentBot(user: BotIdentityLike | null | undefined): boolean {
  return Boolean(user && user.role === 'CLI_BOT' && user.isBot);
}

export function resolveActorType(user: BotIdentityLike | null | undefined): 'AGENT_BOT' | 'CLI_BOT' | 'HUMAN' {
  if (!user) return 'HUMAN';
  if (isAgentBot(user)) return 'AGENT_BOT';
  if (user.role === 'CLI_BOT') return 'CLI_BOT';
  return 'HUMAN';
}
