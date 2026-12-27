import { useState } from 'react';
import { postJson } from '../../lib/requestJson.js';
import { useAppStore } from '../../stores/appStore.js';
import { getModel } from '../../utils/models.js';
import Alert from '../ui/Alert.jsx';
import Button from '../ui/Button.jsx';
import { textStyle } from '../ui/textStyles.js';

/** Asks each provider whether the keys and the models work, without a paid call. */
export default function SetupCheck({ models }) {
  const password = useAppStore((s) => s.password);
  const [isChecking, setIsChecking] = useState(false);
  const [answer, setAnswer] = useState({});

  const check = async () => {
    setIsChecking(true);
    // Steps with the same model get the same answer.
    const slots = [...new Set(Object.values(models))].map((model) => ({ slot: model, model }));
    const next = await postJson('/api/validate-setup', password, { slots }).catch((err) => ({
      error: err.message,
    }));
    setAnswer(next);
    setIsChecking(false);
  };
  return (
    <div>
      <Button onClick={check} disabled={isChecking || Object.keys(models).length === 0}>
        {isChecking ? 'Checking…' : 'Check the keys and models, free'}
      </Button>
      <ul role="status" style={{ ...textStyle, listStyle: 'none', padding: 0 }}>
        {answer.results?.map(({ model, ok, message }) => (
          <li key={model} style={{ marginTop: 'var(--aparture-space-2)' }}>
            {ok ? '✓' : '✗'} {getModel(model)?.name ?? model}: {message}
          </li>
        ))}
      </ul>
      <Alert>{answer.error}</Alert>
    </div>
  );
}
