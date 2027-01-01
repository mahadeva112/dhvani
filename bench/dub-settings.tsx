// Dub settings bench: the real Dub settings card (DubSettingsCard) with
// made-up voices and models, to look at its rows without a project. Open
// bench/dub-settings.html on the "bench" server. Nothing voices.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { AudioEffects } from '../components/AudioEffects';
import { DubSettingsCard } from '../components/DubSettingsCard';
import { DUB_EFFECT_KINDS, effectsLabel, type AudioEffects as AudioEffectsOn } from '../services/audioEffects';
import { defaultSyncOptions } from '../components/SyncPanel';
import type { ElevenLabsModel, Voice } from '../services/elevenLabsService';

const VOICES = [{ voice_id: 'saavi', name: 'Saavi', category: 'professional', labels: {} }] as unknown as Voice[];
const MODELS = [
  { model_id: 'eleven_v4', name: 'Eleven v4' },
  { model_id: 'eleven_v3', name: 'Eleven v3' },
  { model_id: 'eleven_multilingual_v2', name: 'Eleven Multilingual v2' },
] as ElevenLabsModel[];

const Bench = () => {
  const [options, setOptions] = useState(defaultSyncOptions);
  const [modelId, setModelId] = useState('eleven_v4');
  const [expression, setExpression] = useState<'off' | 'neutral' | 'natural'>('off');
  const [effects, setEffects] = useState<AudioEffectsOn | null>({ distance: 'medium' });
  return (
    <div className="h-screen p-6 flex">
      <DubSettingsCard
        voiceId="saavi"
        availableVoices={VOICES}
        onChangeVoice={() => {}}
        modelId={modelId}
        models={MODELS}
        onModelChange={setModelId}
        expression={{ value: expression, onChange: setExpression, takesCues: true, cartesia: false, notTagged: 'Natural needs Eleven v3 or v4.' }}
        effects={{ on: Boolean(effects), label: effectsLabel(effects), onReset: () => setEffects(null), controls: <AudioEffects value={effects} onChange={setEffects} kinds={DUB_EFFECT_KINDS} /> }}
        modelName={MODELS.find((m) => m.model_id === modelId)?.name ?? modelId}
        options={options}
        onOptionsChange={setOptions}
        onOpenAllSettings={() => {}}
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
