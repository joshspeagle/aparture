import { createContext, useContext, useEffect, useState } from 'react';

// Comment boxes inside a review gate unmount when the run continues, so the
// gate's Continue and Skip buttons first save what is typed in them.
const GateDraftsContext = createContext(null);

/** Wraps a gate: its ReviewGateBanner and every comment box it can hold. */
export function GateDrafts({ children }) {
  const [saves] = useState(() => new Set());
  return <GateDraftsContext.Provider value={saves}>{children}</GateDraftsContext.Provider>;
}

/** For a comment box: `save` stores a non-empty draft and is a no-op otherwise. */
export function useGateDraft(save) {
  const saves = useContext(GateDraftsContext);
  // After every render, so that the banner calls the save that has the newest text.
  useEffect(() => {
    saves?.add(save);
    return () => saves?.delete(save);
  });
}

/** For the banner: returns a function that saves every draft in the gate. */
export function useSaveGateDrafts() {
  const saves = useContext(GateDraftsContext);
  return () => saves?.forEach((save) => save());
}
