import sanitizeHtml from 'sanitize-html';

/**
 * S12 - XSS armazenado.
 * A descricao do produto e texto puro: TODA tag HTML e removida antes de salvar.
 * Mesmo que um frontend futuro renderize o campo sem escapar, nao ha script para executar.
 * (Defesa em profundidade: o frontend tambem deve escapar ao renderizar.)
 */
export function toPlainText(value: string): string {
  return sanitizeHtml(value, {
    allowedTags: [],
    allowedAttributes: {},
    disallowedTagsMode: 'discard',
  })
    .replace(/\p{Cc}(?<![\n\t])/gu, '')
    .trim();
}
