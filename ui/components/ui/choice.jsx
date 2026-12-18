import React from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** A select that shows the chosen option's label and lists the rest. */
export function Choice({ id, label, items, value, onChange }) {
  return (
    <Select items={items} value={value} onValueChange={onChange}>
      <SelectTrigger id={id} size="sm" className="setting-select" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
