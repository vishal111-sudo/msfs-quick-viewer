import React, { memo } from 'react';

import { airportCodes } from '../lib/format.mjs';
import { PhotoCard } from './PhotoCard.jsx';

function SceneryCardImpl({ pkg, onOpen }) {
  const conflict = pkg.conflicts.length > 0;
  return (
    <PhotoCard
      src={pkg.thumbnailUrl}
      title={pkg.title}
      note={airportCodes(pkg, 1)}
      badge={conflict ? 'Possible conflict' : pkg.status === 'Disabled' ? 'Disabled' : null}
      warn={conflict}
      dim={pkg.status === 'Disabled'}
      data-id={pkg.id}
      onOpen={() => onOpen(pkg.id)}
    />
  );
}

export const SceneryCard = memo(SceneryCardImpl);
