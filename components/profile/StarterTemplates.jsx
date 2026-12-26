import { STARTER_TEMPLATES } from '../../lib/profile/starterTemplates.js';
import Button from '../ui/Button.jsx';
import Card from '../ui/Card.jsx';
import { quietStyle, textStyle } from '../ui/textStyles.js';

/** Example profiles for a reader who starts with an empty one. */
export default function StarterTemplates({ onPick }) {
  return (
    <section aria-label="Starter templates" style={{ marginBottom: 'var(--aparture-space-6)' }}>
      <p style={textStyle}>
        Start from an example, and replace its text with your own work. Each one also sets arXiv
        categories.
      </p>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 'var(--aparture-space-3)',
        }}
      >
        {STARTER_TEMPLATES.map((template) => (
          <Card key={template.id} style={{ padding: 'var(--aparture-space-4)' }}>
            <h3 style={{ ...textStyle, fontWeight: 600, margin: 0 }}>{template.name}</h3>
            <p style={{ ...quietStyle, fontSize: 'var(--aparture-text-xs)' }}>
              {template.description}
            </p>
            <Button onClick={() => onPick(template)}>Use this one</Button>
          </Card>
        ))}
      </div>
    </section>
  );
}
