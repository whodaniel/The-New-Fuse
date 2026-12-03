import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '../select';

describe('Select UI component', () => {
  it('displays human-readable option labels instead of raw values and supports textValue', () => {
    render(
      <Select value="personal-professional" onValueChange={vi.fn()}>
        <SelectTrigger aria-label="Focus mode">
          <SelectValue placeholder="Choose focus" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="platform-dev">Platform / codebase</SelectItem>
          <SelectItem value="personal-professional">Personal · Professional</SelectItem>
        </SelectContent>
      </Select>
    );

    expect(screen.getByRole('button', { name: 'Focus mode' })).toHaveTextContent(
      'Personal · Professional'
    );
  });

  it('uses textValue for rich JSX SelectItems and toggles/selects cleanly', () => {
    const onValueChange = vi.fn();

    const Harness = () => {
      const [val, setVal] = useState('orchestrator-auto');
      return (
        <Select
          value={val}
          onValueChange={(next) => {
            setVal(next);
            onValueChange(next);
          }}
        >
          <SelectTrigger aria-label="AI Source">
            <SelectValue placeholder="Select AI source" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Automatic</SelectLabel>
              <SelectItem value="orchestrator-auto" textValue="TNF Auto (Orchestrator)">
                <div>
                  <span>TNF Auto (Orchestrator)</span>
                  <span>Auto route</span>
                </div>
              </SelectItem>
              <SelectItem value="relay:local" textValue="Local Relay">
                <div>
                  <span>Local Relay</span>
                  <span>Local online</span>
                </div>
              </SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      );
    };

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'AI Source' });
    expect(trigger).toHaveTextContent('TNF Auto (Orchestrator)');

    // Open
    fireEvent.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    // Toggle closed by clicking trigger again
    fireEvent.click(trigger);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Re-open and choose second option
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: 'Local Relay' }));

    expect(onValueChange).toHaveBeenCalledWith('relay:local');
    expect(trigger).toHaveTextContent('Local Relay');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes on Escape and honors disabled prop', () => {
    render(
      <>
        <Select value="a" onValueChange={vi.fn()}>
          <SelectTrigger aria-label="Enabled select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Alpha</SelectItem>
          </SelectContent>
        </Select>

        <Select value="b" disabled onValueChange={vi.fn()}>
          <SelectTrigger aria-label="Disabled select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="b">Beta</SelectItem>
          </SelectContent>
        </Select>
      </>
    );

    const enabledTrigger = screen.getByRole('button', { name: 'Enabled select' });
    fireEvent.click(enabledTrigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    const disabledTrigger = screen.getByRole('button', { name: 'Disabled select' });
    expect(disabledTrigger).toBeDisabled();
  });
});
