/**
 * v0.14.0 (G1): prompt-intent parsing helpers are a three-free, brain-free
 * leaf. `implementationPlan` (and therefore the store / /projects entry graph)
 * imports them from here instead of coDirectorBrain, whose graph reaches
 * motionStageLibrary, studioEdits and the Vector Trace engine.
 * coDirectorBrain re-exports every name for backwards compatibility.
 */
export function parseRequestedDurationSec(prompt: string): number | null {
  const text = prompt.toLowerCase().replace(/\bone\s+minute\b/g, '1 minute');
  const minutes = text.match(/\b(\d+(?:\.\d+)?)\s*min(?:ute)?s?\b/);
  const seconds = text.match(/\b(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:seconds?|secs?|s)\b/);
  const value = minutes ? Number(minutes[1]) * 60 : seconds ? Number(seconds[1]) : 0;
  return Number.isFinite(value) && value > 0 && value <= 3600 ? value : null;
}

export function parseRequestedFilmDurationSec(prompt: string): number | null {
  const explicitTotal = /\b(?:total\s+(?:duration|runtime)|(?:film|video|reel|movie)\s+(?:duration|runtime)|(?:entire|whole)\s+(?:film|video|reel))\b/i.test(prompt);
  const newFilm = /\b(?:create|make|build|generate|design|propose)\b/i.test(prompt) && /\b(?:film|video|reel|movie|trailer|explainer)\b/i.test(prompt);
  return explicitTotal || newFilm ? parseRequestedDurationSec(prompt) : null;
}

export function parseRequestedBeatCount(prompt: string, currentCount?: number): number | undefined {
  const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, sixteen: 16, twenty: 20 };
  const normalized = prompt.toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|sixteen|twenty)\b/g, (word) => String(numbers[word]));
  const match = normalized.match(/\b(\d+)\s*[- ]?beats?\b/);
  if (!match) return undefined;
  // "One beat at a time" / "1 beat at a time" describes HOW to build, never
  // how long the film is (owner report, Wisp export): the owner's plea to
  // finish one beat at a time was read as a 1-beat film demand and every
  // reply died on "Expected 1 complete beats; received 8".
  if (/^\s+at\s+a\s+time\b/.test(normalized.slice((match.index ?? 0) + match[0].length))) return undefined;
  const prefix = normalized.slice(Math.max(0, (match.index ?? 0) - 45), match.index);
  if (/\b(?:last|first|next|previous|these|those|selected|remaining|final)\s*$/.test(prefix) || /\b(?:fix|inspect|resize|review|check|edit)\b/.test(prefix) && !/\b(?:create|build|make|generate|total|exactly|keep)\b/.test(prefix)) return undefined;
  const value = Number(match[1]);
  if (value < 1 || value > 128) return undefined;
  return currentCount && /\b(add|append)\b/.test(normalized) ? Math.min(128, currentCount + value) : value;
}

export function buildDurationPacingContract(seconds: number | null): string | undefined {
  if (!seconds) return undefined;
  const minimum = Math.max(1, Math.ceil(seconds / 30));
  const maximum = Math.max(minimum, Math.min(128, Math.floor(seconds)));
  return `Requested duration: ${seconds} seconds. Choose ${minimum} to ${maximum} complete beats, with each duration within 1..30 seconds, to serve the narrative and readable content. The final sum must match the requested duration within 0.5 seconds. If the narration cannot fit, revise the plan or explain the conflict; do not silently stretch the film. An explicit owner beat count takes precedence over a suggested count.`;
}

export function isClearScreenCommand(prompt: string): boolean {
  return /^(?:clear|wipe|reset|empty)\s+(?:the\s+)?(?:screen|stage|canvas|all beats)[.!\s]*$/i.test(prompt.trim());
}

export function isTechnicalExplanationRequest(prompt: string): boolean {
  return /\b(?:exact(?:ly)?|specific|precise)\b[^.?!\n]{0,120}\b(?:props?|properties|errors?|syntax|code|validation)\b/i.test(prompt)
    || /\b(?:what|which)\s+(?:exactly\s+)?(?:props?|properties|errors?|syntax)\b/i.test(prompt)
    || /\b(?:show|print|explain|give)\s+(?:me\s+)?(?:the\s+|an?\s+)?(?:exact\s+)?(?:error|code|syntax|property|properties|example|sample)\b/i.test(prompt)
    || /\b(?:show me|explain|tell me)\s+how\s+(?:to|it)\b/i.test(prompt) && /\b(?:code|syntax|props?|properties|example|sample)\b/i.test(prompt)
    || /\bwhy\s+(?:did|does|is|was)\b[^.?!\n]{0,120}\b(?:fail|failed|error|reject|invalid|not work)\b/i.test(prompt)
    || /\bwhat\s+(?:went wrong|happened|was the error|did the provider say)\b/i.test(prompt)
    || /^(?:an?\s+)?(?:example|sample)\b/i.test(prompt.trim());
}

/**
 * Conversation gate (export 12): the owner said "Hey" and the system treated
 * it as a build order — provider attempts burned, a film was committed, and
 * follow-up chat was written into the film's narration. Greetings, small
 * talk, thanks, and meta-conversation about the assistant itself are
 * reply-only: no provider turn, no canvas change, no voice synthesis.
 * Anything carrying a real make/change/inspect request is NOT conversation.
 */
export function isConversationOnlyPrompt(prompt: string): boolean {
  const normalized = prompt.trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ');
  if (!normalized) return true;
  const bare = normalized.replace(/[!?.,\s]+$/, '');
  const pure = new Set([
    'hey', 'hey there', 'hi', 'hi there', 'hello', 'hello there', 'he', 'yo', 'hiya', 'howdy', 'sup', "what's up",
    'good morning', 'good afternoon', 'good evening',
    'ok', 'okay', 'thanks', 'thank you', 'thanks a lot', 'cool', 'great', 'nice', 'got it', 'alright', 'perfect',
    'who are you', 'what are you', 'what can you do', 'how can you help', 'help',
  ]);
  if (pure.has(bare)) return true;
  if (isTechnicalExplanationRequest(prompt) && !/\b(?:please|then|also|now)\s+(?:apply|change|edit|fix|build|create|make|add|remove|replace)\b/i.test(prompt) && !/^(?:apply|change|edit|fix|build|create|make|add|remove|replace)\s+(?:it|this|that|the|my|our|beat|layer|film|canvas)\b/i.test(prompt.trim())) return true;
  // H11: greeting with a name/filler tail ("hey ember", "hi there bot") and
  // "let's talk/chat" variants are conversation, never build orders.
  if (/^(?:hey|hi|hello|yo|hiya|howdy|sup)\b(?:\s+\w+){0,3}$/.test(bare) && !/\b(?:build|make|create|delete|remove|change|add|fix)\b/.test(bare)) return true;
  if (/^(?:hmm|uh|um|well|so|ok|okay)(?:\s+\w+){0,2}\s+(?:let'?s|lets|wanna|want to)\s+(?:talk|chat)\b/.test(normalized)) return true;
  if (/\blet'?s\s+(?:talk|chat)\b/.test(normalized) && bare.length <= 40 && !/\b(?:build|make|create|delete|remove|change|add|fix|edit)\b/.test(normalized)) return true;
  // "Don't build / just talk" is an explicit stop order, even though it names building.
  if (/\b(?:don'?t|do not|never)\s+(?:build|make|change|edit)\b/.test(normalized) || /\bstop building\b/.test(normalized)) return true;
  const sceneQuestion =
    /\b(?:can you see|what(?:'s| is) (?:on|in)|currently on|on the beat|on the stage|on the canvas|my screen)\b/i.test(normalized);
  if (/\b(?:didn'?t|did not|never)\s+(?:print|show|display|say|reply|respond)\b/.test(normalized) || /\bwhat(?:'s| is) going on\b/.test(normalized)) return true;
  if (/\b(?:tell me|show me|explain)\s+(?:exactly\s+)?(?:what|how)\s+(?:i should|to)\s+(?:do|change|edit|fix)\b/.test(normalized) && !/\b(?:please|can you|could you)\s+(?:change|edit|fix|apply)\b/.test(normalized)) return true;
  if (sceneQuestion && !/\b(?:change|edit|fix|add|remove|delete|move|resize|apply|build|make|create)\b/.test(normalized)) return true;
  const metaConversation =
    /\bi (?:only|just) said\b/.test(normalized) ||
    /\bi didn'?t ask (?:for anything|you to build)\b/.test(normalized) ||
    /\bi did not ask (?:for anything|you to build)\b/.test(normalized) ||
    /\bjust (?:wanted|want) to talk\b/.test(normalized) ||
    /\bhave a conversation\b/.test(normalized) ||
    /\bcan (?:we|you) (?:just )?(?:talk|chat)\b/.test(normalized) ||
    /\byou (?:don'?t|do not) know how to\b/.test(normalized) ||
    /\bnot asking (?:you )?to build\b/.test(normalized);
  if (!metaConversation) return false;
  // A meta complaint that also gives a concrete edit ("…delete beat 2") is an edit.
  const concreteEdit = /\b(?:undo|redo|delete|remove|change|edit|fix|add|move|resize|replace|rebuild)\b[^.?!]*\b(?:beat|layer|film|canvas|title|music|voice|text|it|this|that)\b/.test(normalized);
  return !concreteEdit;
}
