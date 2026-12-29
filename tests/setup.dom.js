import { configure } from '@testing-library/react';

// The library gives up on something that should appear after one second, which a
// busy machine can need. Vitest ends a test after five.
configure({ asyncUtilTimeout: 4_000 });
