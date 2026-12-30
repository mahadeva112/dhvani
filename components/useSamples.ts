import { useEffect, useRef, useState } from 'react';
import { fetchSamples, type Samples } from '../services/sampleScripts';

/** The sample scripts of a dub language; `keep` puts in what a call answered. `error` when they could not be read. */
export const useSamples = (language: string) => {
  const [samples, setSamples] = useState<Samples | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onScreen = useRef(language);
  onScreen.current = language;
  useEffect(() => {
    const controller = new AbortController();
    const read = () =>
      fetchSamples(language, { signal: controller.signal })
        .then((answer) => {
          if (controller.signal.aborted) return;
          setSamples(answer);
          setError(null);
        })
        .catch((err) => !controller.signal.aborted && setError(err instanceof Error ? err.message : 'The samples could not be read.'));
    void read();
    // Another window of Dhvani may have changed them.
    window.addEventListener('focus', read);
    return () => {
      controller.abort();
      window.removeEventListener('focus', read);
    };
  }, [language]);
  return {
    samples: samples?.language === language ? samples : null,
    error,
    keep: (answer: Samples) => answer.language === onScreen.current && setSamples(answer),
  };
};
