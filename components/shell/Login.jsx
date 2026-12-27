import { useState } from 'react';
import Alert from '../ui/Alert.jsx';
import Button from '../ui/Button.jsx';
import Input from '../ui/Input.jsx';
import { quietStyle } from '../ui/textStyles.js';
import Wordmark from './Wordmark.jsx';

/**
 * Password login screen shown before the application shell mounts.
 *
 * @param {object} props
 * @param {(password: string) => Promise<void>} props.login
 */
export default function Login({ login }) {
  const [password, setPassword] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setIsChecking(true);
    setError(null);
    try {
      await login(password);
    } catch (err) {
      const isWrong = err.message === 'Invalid password';
      setError(
        isWrong
          ? 'Invalid password. After several wrong tries, wait a few seconds first.'
          : `The password could not be checked: ${err.message}`
      );
      setIsChecking(false);
    }
  };
  return (
    <main
      style={{
        minHeight: '100vh',
        background: 'var(--aparture-bg)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--aparture-space-6)',
      }}
    >
      <form
        onSubmit={submit}
        style={{
          background: 'var(--aparture-surface)',
          border: '1px solid var(--aparture-hairline)',
          borderRadius: '4px',
          padding: 'var(--aparture-space-8)',
          maxWidth: '400px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--aparture-space-4)',
        }}
      >
        <h1 style={{ display: 'flex', justifyContent: 'center' }}>
          <Wordmark height={96} />
        </h1>
        <p style={{ ...quietStyle, textAlign: 'center', margin: 0 }}>
          Enter the <code>ACCESS_PASSWORD</code> from your <code>.env.local</code> file.
        </p>
        <Input
          type="password"
          aria-label="Password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter password"
        />
        <Button type="submit" variant="primary" disabled={isChecking || !password.trim()}>
          {isChecking ? 'Checking…' : 'Unlock'}
        </Button>
        <p style={{ ...quietStyle, textAlign: 'center', margin: 0 }}>
          First time here?{' '}
          <a
            href="https://joshspeagle.github.io/aparture/start/app"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: 'underline' }}
          >
            Install guide ↗
          </a>
        </p>
        <Alert style={{ margin: 0 }}>{error}</Alert>
      </form>
    </main>
  );
}
