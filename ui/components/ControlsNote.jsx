import React, { useState } from 'react';
import { Choice } from '@/components/ui/choice';

import { controlDetail } from '../lib/format.mjs';
import { toast } from '../lib/ui.js';

const api = window.api;

const AUTO = 'auto';
const CHOICES = ['yoke', 'stick', 'sidestick', 'sideyoke', 'cyclic', 'none'];

const SOURCE_NOTES = {
  hand: 'Set by you.',
  type: 'From the list of aircraft types built into the app.',
  files: 'Read from the add-on’s own cockpit files.',
  category: 'Every helicopter has one.',
};

/** What the pilot holds, how the app knows, and a way to put it right. */
export function ControlsNote({ aircraft, onSaved }) {
  const [busy, setBusy] = useState(false);

  async function choose(value) {
    if (busy) return;
    setBusy(true);
    const result = await api.setControl(aircraft.id, value === AUTO ? null : value).catch(() => ({ ok: false }));
    setBusy(false);
    if (!result.ok) {
      toast('Could not save that', 'error');
      return;
    }
    toast(value === AUTO ? 'Back to the app’s own answer' : `Set to ${controlDetail(value)}`);
    onSaved();
  }

  return (
    <section className="section" id="controls-section" data-control={aircraft.control} data-source={aircraft.controlSource || 'none'}>
      <h3>Controls</h3>
      <div className="controls-row">
        <strong id="control-kind">{controlDetail(aircraft.control)}</strong>
        <Choice
          id="control-choice"
          label="Set the control type"
          items={[
            { value: AUTO, label: 'Let the app decide' },
            ...CHOICES.map((value) => ({ value, label: controlDetail(value) })),
          ]}
          value={aircraft.controlSource === 'hand' ? aircraft.control : AUTO}
          onChange={choose}
        />
      </div>
      <p className="setting-note">
        {SOURCE_NOTES[aircraft.controlSource] || 'The app does not know this one. Pick it here once you have seen the cockpit.'}
      </p>
    </section>
  );
}
