import { renderTemplate } from '../llm/renderTemplate.js';

const REQUIRED_SLOTS = ['profile', 'papers'];

export function renderSynthesisPrompt(template, context) {
  for (const slot of REQUIRED_SLOTS) {
    if (!template.includes(`{{${slot}}}`)) {
      throw new Error(`missing template slot: {{${slot}}}`);
    }
  }
  return renderTemplate(template, {
    profile: context.profile,
    papers: JSON.stringify(context.papers ?? [], null, 2),
  });
}
