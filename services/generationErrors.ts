/*
 * Generate boxes: what a failed generation means, in plain words. The gateway's
 * own reply stays whole under Details; on top go a short title and what to do.
 */

export interface GenerationProblem {
  /** A few words: what went wrong. */
  title: string;
  /** One or two sentences: what to do about it. */
  fix: string;
  /** The gateway's own message, pulled out of its JSON when it has one. */
  said: string;
  /** Everything the error said, as it came. */
  details: string;
}

const KIND_NAME = { image: 'image', video: 'video' } as const;
const SETTINGS = { image: 'API settings → Image generation', video: 'API settings → Video generation' } as const;

/** The upstream message inside a gateway error ("message": "…"), unescaped; '' when there is none. */
export const upstreamMessage = (raw: string): string => {
  const found = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw);
  if (!found) return '';
  try {
    return (JSON.parse(`"${found[1]}"`) as string).trim();
  } catch {
    return found[1].trim();
  }
};

/** The HTTP status in "… request failed (404): …", or 0. */
const statusIn = (raw: string, status?: number) => {
  if (status && status >= 400) return status;
  const found = /\((\d{3})\)/.exec(raw) ?? /\b(?:status|code)"?\s*[:=]\s*(\d{3})\b/i.exec(raw);
  return found ? Number(found[1]) : 0;
};

export const explainGenerationError = (
  raw: string,
  kind: 'image' | 'video',
  model?: string,
  status?: number,
): GenerationProblem => {
  const details = (raw || 'The request failed.').trim();
  const said = upstreamMessage(details);
  const text = `${details} ${said}`;
  const code = statusIn(details, status);
  const name = KIND_NAME[kind];
  const where = SETTINGS[kind];
  const theModel = model ? `“${model}”` : `the ${name} model`;
  const out = (title: string, fix: string): GenerationProblem => ({ title, fix, said, details });

  if (/Set (a|the) .* in API settings/i.test(details)) return out(`${kind === 'image' ? 'Image' : 'Video'} generation isn't set up`, details);
  if (/clip is gone or busy/i.test(details)) return out("The new take couldn't be placed", 'The clip was removed or is being changed. Generate again on the clip, or in a free spot.');
  if (/Video edit closed|app closed/i.test(details)) return out('Stopped before it was done', 'Video edit closed while it was being made, so nothing was placed. Press Try again.');
  if (/failed to fetch|fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|could not reach|network ?error/i.test(text)) {
    return out("Can't reach the gateway", `Check the gateway address in ${where}, and that the gateway is running.`);
  }
  if (/timed? ?out|ETIMEDOUT|took too long|still working after/i.test(text)) {
    return out('The gateway took too long', 'Try again in a moment. A shorter box or a simpler prompt can help.');
  }
  if (/safety|content policy|moderation|responsible ?ai|prohibited|blocked|sensitive content|filtered/i.test(text)) {
    return out("The prompt was refused by the model's safety check", 'Change the wording and try again. Real people, brands and violent scenes are often refused.');
  }
  if (code === 429 || /rate.?limit|quota|RESOURCE_EXHAUSTED|too many requests|billing|insufficient (funds|credit|balance)/i.test(text)) {
    return out('Quota or rate limit reached', `Wait a minute and try again, or check the account's quota and billing for ${theModel}.`);
  }
  if (code === 404 || /not ?found|NotFoundError|NOT_FOUND|does not exist|no such model|unknown model|invalid model|model .* not (available|supported)/i.test(text)) {
    const region = /region|location/i.test(text) ? ' It may also not be offered in the region the gateway uses.' : '';
    return out(
      `The ${name} model isn't available`,
      `The gateway can't find ${theModel}, or your account has no access to it.${region} Pick another ${name} model in ${where}.`
    );
  }
  if (code === 401 || code === 403 || /unauthori[sz]ed|forbidden|PERMISSION_DENIED|permission|api.?key|invalid (bearer|token|key)|authenticat/i.test(text)) {
    return out('The gateway refused the key', `Check the key in ${where}, and that it is allowed to use ${theModel}.`);
  }
  if (/media_gateway_response|did not return|invalid JSON|unknown video job status/i.test(text)) {
    return out("The gateway's answer wasn't usable", `It may not support ${kind === 'image' ? '/images/generations' : '/videos'} for ${theModel}. Check the address and model in ${where}.`);
  }
  if (code === 400 || code === 422 || /invalid|unsupported|not supported|bad request/i.test(text)) {
    return out(
      `The ${name} model didn't accept the request`,
      `${model ? `“${model}”` : 'The model'} may not take this picture size, length${kind === 'video' ? ' or start picture' : ''}. Try another model, or change the box.`
    );
  }
  if (code >= 500) return out('The gateway had a problem on its side', 'Try again in a moment. If it keeps failing, the gateway or the model is down.');
  return out("It didn't work", said || (details.length > 220 ? `${details.slice(0, 220)}…` : details));
};
