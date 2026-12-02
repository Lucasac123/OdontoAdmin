export interface RememberedAISession {
  userId: string;
  sessionId: string;
}

// Lives only in memory: survives tab switches, resets when the app is closed or reloaded.
let rememberedSession: RememberedAISession | null = null;

export function getRememberedAISessionId(userId: string | null | undefined): string | null {
  if (!userId || !rememberedSession) return null;
  return rememberedSession.userId === userId ? rememberedSession.sessionId : null;
}

export function setRememberedAISession(
  userId: string | null | undefined,
  sessionId: string | null
): void {
  if (!userId || !sessionId) {
    rememberedSession = null;
    return;
  }
  rememberedSession = { userId, sessionId };
}

export function clearRememberedAISession(): void {
  rememberedSession = null;
}

export function pickSessionToRestore<T extends { id: string }>(
  sessions: T[],
  userId: string | null | undefined,
  currentActiveSessionId: string | null
): T | null {
  if (currentActiveSessionId) return null;
  const rememberedId = getRememberedAISessionId(userId);
  if (!rememberedId) return null;
  return sessions.find((s) => s.id === rememberedId) ?? null;
}
