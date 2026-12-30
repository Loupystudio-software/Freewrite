import React, { useState } from "react";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange"> & {
  value: number;
  onChange: (value: number) => void;
};

/**
 * A number field that keeps what is being typed. A half-typed number ("-",
 * "1.", or nothing) has no value yet; showing the stored number instead would
 * erase it, and "-5" would come out as "05".
 */
export function NumberInput({ value, onChange, onBlur, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  // A change from elsewhere (another person, a reset) wins over an old draft.
  const shown = draft !== null && (draft === "" || Number(draft) === value) ? draft : String(value);
  return (
    <input
      {...rest}
      type="number"
      step="any"
      value={shown}
      onChange={(e) => {
        const text = e.target.value;
        // "-" alone reads as "": the browser keeps it on screen, so only remember that it is unfinished.
        setDraft(text);
        if (text !== "") onChange(Number(text));
        else if (!e.target.validity.badInput) onChange(0);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
}
