'use strict';
// AI-herkenning van uitgangen, nooduitgangen en trappen op een plattegrond
// via de Claude API. Draait in het hoofdproces zodat de API-sleutel niet in
// de webpagina terechtkomt.

const Anthropic = require('@anthropic-ai/sdk');

const MODEL = 'claude-opus-5-5';

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'x', 'y', 'confidence'],
        properties: {
          type: { type: 'string', enum: ['uitgang', 'nooduitgang', 'trap'] },
          x: { type: 'number', description: 'Horizontale positie, 0 = linkerrand, 1 = rechterrand van de afbeelding' },
          y: { type: 'number', description: 'Verticale positie, 0 = bovenrand, 1 = onderrand van de afbeelding' },
          confidence: { type: 'number', description: 'Zekerheid tussen 0 en 1' },
        },
      },
    },
  },
};

const PROMPT =
  'Dit is een bouwkundige plattegrond (bovenaanzicht) van één verdieping. ' +
  'Zoek de deuren in de buitengevel waarlangs je het gebouw kunt verlaten (type "uitgang"; ' +
  'gebruik "nooduitgang" als de deur er duidelijk uitziet als nooduitgang, bijvoorbeeld aan het eind van een gang of met "NOODUITGANG" erbij) ' +
  'en de trappenhuizen of trappen (type "trap"). ' +
  'Geef voor elk onderdeel het midden van de deuropening of van de trap als relatieve coördinaten (0 tot 1) ten opzichte van de hele afbeelding. ' +
  'Geef alleen onderdelen die je echt ziet; binnendeuren tussen kamers tellen niet mee.';

/**
 * @param {string} apiKey
 * @param {string} base64 JPEG-afbeelding (base64, zonder data:-prefix)
 * @returns {Promise<{status:'ok', items:Array}|{status:'error', message:string}>}
 */
async function detectExits(apiKey, base64) {
  if (!apiKey) return { status: 'error', message: 'Er is geen API-sleutel ingesteld.' };
  const client = new Anthropic({ apiKey, timeout: 180000, maxRetries: 2 });
  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64 } },
          { type: 'text', text: PROMPT },
        ],
      }],
    });
    if (response.stop_reason === 'refusal') {
      return { status: 'error', message: 'De AI kon deze tekening niet beoordelen.' };
    }
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const parsed = JSON.parse(text);
    const items = (parsed.items || [])
      .filter((i) => i && Number.isFinite(i.x) && Number.isFinite(i.y))
      .map((i) => ({ ...i, x: Math.max(0, Math.min(1, i.x)), y: Math.max(0, Math.min(1, i.y)) }));
    return { status: 'ok', items };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { status: 'error', message: 'De API-sleutel is ongeldig.' };
    if (err instanceof Anthropic.RateLimitError) return { status: 'error', message: 'Te veel aanvragen; probeer het over een minuut opnieuw.' };
    if (err instanceof Anthropic.APIConnectionError) return { status: 'error', message: 'Geen verbinding met internet of met de AI-dienst.' };
    if (err instanceof Anthropic.APIError) return { status: 'error', message: `AI-dienst gaf een fout (${err.status}): ${err.message}` };
    return { status: 'error', message: 'AI-herkenning mislukt: ' + err.message };
  }
}

module.exports = { detectExits, MODEL };
