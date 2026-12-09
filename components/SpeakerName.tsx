import React from 'react';

/** "Speaker 2" as "S2"; any other name is kept as it is. */
export const speakerShortName = (name: string) => {
  const numbered = name.match(/^Speaker\s+(\d+)$/i);
  return numbered ? `S${numbered[1]}` : name;
};

/**
 * A speaker's name where it is shown: "S2" on a small screen (narrower than
 * Tailwind's xl, 1280 px), "Speaker 2" on a big one. A name the user gave is
 * shown whole on both.
 */
export const SpeakerName: React.FC<{ name: string; short?: string }> = ({ name, short = speakerShortName(name) }) =>
  short === name ? (
    <>{name}</>
  ) : (
    <>
      <span className="xl:hidden">{short}</span>
      <span className="hidden xl:inline">{name}</span>
    </>
  );
