import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { api } from '../api.js';
import { mountDeck } from '../health/deck.js';

// Health keeps its own look, so it draws itself into a shadow root and only
// tells the page which view is open. See health/deck.js.
const HealthPage = forwardRef(function HealthPage({ onTab, onReady }, ref) {
  const holder = useRef(null);
  const deck = useRef(null);

  useEffect(() => {
    deck.current = mountDeck(holder.current, { api, onTab, onReady });
    return () => {
      deck.current.destroy();
      deck.current = null;
    };
  }, [onTab, onReady]);

  useImperativeHandle(ref, () => ({
    setTab: (tab) => deck.current?.setTab(tab),
    openSettings: () => deck.current?.openSettings()
  }));

  return <div ref={holder} />;
});

export default HealthPage;
